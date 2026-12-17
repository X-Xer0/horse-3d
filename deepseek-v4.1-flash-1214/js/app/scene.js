/* Studio stage: renderer, environment, lights, arena floor, camera rig,
   orbit controls, tweened camera presets and PNG capture. */

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const TAU = Math.PI * 2;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const lerp = (a, b, t) => a + (b - a) * t;
const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

export const VIEWS = {
  hero: { label: 'Hero', pos: [4.30, 2.08, 4.00], target: [0, 0.98, 0.10], fov: 31 },
  profile: { label: 'Profile', pos: [5.95, 1.28, 0.70], target: [0, 0.99, 0.50], fov: 31 },
  head: { label: 'Head', pos: [2.20, 1.98, 2.78], target: [0.02, 1.58, 1.02], fov: 30 },
  rear: { label: 'Rear', pos: [3.25, 2.05, -4.45], target: [0, 0.98, -0.32], fov: 31 },
  low: { label: 'Low', pos: [3.45, 0.66, 4.55], target: [0, 1.06, 0.12], fov: 33 },
};
export const VIEW_LIST = ['hero', 'profile', 'head', 'rear', 'low'];

function makeBackdrop() {
  const c = document.createElement('canvas');
  c.width = 1600; c.height = 900;
  const g = c.getContext('2d');
  const lg = g.createLinearGradient(0, 0, 0, 900);
  lg.addColorStop(0, '#191a20');
  lg.addColorStop(0.5, '#111216');
  lg.addColorStop(1, '#08090b');
  g.fillStyle = lg; g.fillRect(0, 0, 1600, 900);

  // warm glow behind the subject
  let rg = g.createRadialGradient(930, 430, 20, 930, 430, 640);
  rg.addColorStop(0, 'rgba(214,166,110,0.34)');
  rg.addColorStop(0.4, 'rgba(160,120,80,0.14)');
  rg.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = rg; g.fillRect(0, 0, 1600, 900);

  // cool rim glow on the far side
  rg = g.createRadialGradient(250, 270, 20, 250, 270, 580);
  rg.addColorStop(0, 'rgba(86,120,182,0.18)');
  rg.addColorStop(0.5, 'rgba(48,70,112,0.06)');
  rg.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = rg; g.fillRect(0, 0, 1600, 900);

  // horizon haze
  rg = g.createRadialGradient(800, 610, 40, 800, 610, 720);
  rg.addColorStop(0, 'rgba(140,108,78,0.15)');
  rg.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = rg; g.fillRect(0, 0, 1600, 900);

  // vignette
  rg = g.createRadialGradient(800, 450, 280, 800, 450, 980);
  rg.addColorStop(0, 'rgba(0,0,0,0)');
  rg.addColorStop(1, 'rgba(0,0,0,0.6)');
  g.fillStyle = rg; g.fillRect(0, 0, 1600, 900);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeFloorTexture(anisotropy) {
  const size = 1024;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const rg = g.createRadialGradient(512, 512, 20, 512, 512, 512);
  rg.addColorStop(0, '#a3855c');
  rg.addColorStop(0.26, '#866b49');
  rg.addColorStop(0.56, '#5b4935');
  rg.addColorStop(0.82, '#2f2821');
  rg.addColorStop(1, '#141312');
  g.fillStyle = rg; g.fillRect(0, 0, size, size);

  // groomed-arena arcs
  let seed = 12345;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let r = 70; r < 505; r += 22 + Math.floor(rnd() * 12)) {
    g.strokeStyle = `rgba(255,236,210,${0.02 + rnd() * 0.028})`;
    g.lineWidth = 1 + rnd() * 1.6;
    g.beginPath();
    g.arc(512, 512, r, rnd() * TAU, rnd() * TAU + 0.9 + rnd() * 1.2);
    g.stroke();
    g.strokeStyle = `rgba(20,15,10,${0.03 + rnd() * 0.03})`;
    g.beginPath();
    g.arc(512, 512, r + 2.4, rnd() * TAU, rnd() * TAU + 1.0 + rnd() * 1.5);
    g.stroke();
  }
  // sand grains
  for (let i = 0; i < 16000; i++) {
    const a = rnd() * TAU, rr = Math.sqrt(rnd()) * 512;
    const x = 512 + Math.cos(a) * rr, y = 512 + Math.sin(a) * rr;
    const light = rnd() > 0.48;
    g.fillStyle = light ? `rgba(255,238,212,${0.02 + rnd() * 0.05})` : `rgba(0,0,0,${0.03 + rnd() * 0.06})`;
    const s = 0.8 + rnd() * 1.5;
    g.fillRect(x, y, s, s);
  }
  // soft central pool highlight
  const pool = g.createRadialGradient(470, 470, 10, 512, 512, 430);
  pool.addColorStop(0, 'rgba(255,240,215,0.12)');
  pool.addColorStop(1, 'rgba(255,240,215,0)');
  g.fillStyle = pool; g.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}

function makeContactShadowTexture() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 256;
  const g = c.getContext('2d');
  const rg = g.createRadialGradient(128, 128, 8, 128, 128, 124);
  rg.addColorStop(0, 'rgba(0,0,0,0.62)');
  rg.addColorStop(0.45, 'rgba(0,0,0,0.34)');
  rg.addColorStop(0.8, 'rgba(0,0,0,0.08)');
  rg.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = rg; g.fillRect(0, 0, 256, 256);
  return new THREE.CanvasTexture(c);
}

export function createStage(canvas) {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: false,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: true,
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.02;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  scene.background = makeBackdrop();
  scene.fog = new THREE.Fog(0x0c0d10, 10.5, 21);

  const camera = new THREE.PerspectiveCamera(VIEWS.hero.fov, 1, 0.05, 70);

  const controls = new OrbitControls(camera, canvas);
  controls.target.set(...VIEWS.hero.target);
  controls.enableDamping = true;
  controls.dampingFactor = 0.075;
  controls.enablePan = false;
  controls.minDistance = 1.05;
  controls.maxDistance = 13;
  controls.minPolarAngle = Math.PI * 0.06;
  controls.maxPolarAngle = Math.PI * 0.53;
  controls.rotateSpeed = 0.72;
  controls.zoomSpeed = 0.85;
  // Auto-orbit is driven from update() with real elapsed time (see below):
  // OrbitControls' built-in autoRotate scales by the frame delta, which the
  // main loop clamps, so it would crawl on slow GPUs and software WebGL.
  const AUTO_ORBIT_RATE = 0.13; // rad/s, ~48 s per revolution

  /* --------------------------- environment ------------------------ */
  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment(renderer);
  const envRT = pmrem.fromScene(room, 0.04);
  scene.environment = envRT.texture;
  pmrem.dispose();

  /* ----------------------------- lights --------------------------- */
  const hemi = new THREE.HemisphereLight(0xc2d5f2, 0x33241a, 0.54);
  scene.add(hemi);

  const key = new THREE.DirectionalLight(0xfff0dc, 2.25);
  key.position.set(4.4, 6.6, 4.6);
  key.target.position.set(0, 1.02, 0.0);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.camera.left = -3.6;
  key.shadow.camera.right = 3.6;
  key.shadow.camera.top = 3.8;
  key.shadow.camera.bottom = -2.4;
  key.shadow.camera.near = 1.5;
  key.shadow.camera.far = 18;
  key.shadow.bias = -0.00025;
  key.shadow.normalBias = 0.022;
  key.shadow.radius = 3.2;
  scene.add(key, key.target);

  const rim = new THREE.DirectionalLight(0xa8c4f4, 1.08);
  rim.position.set(-4.8, 3.6, -5.4);
  rim.target.position.set(0, 1.15, -0.1);
  scene.add(rim, rim.target);

  const fill = new THREE.DirectionalLight(0xffd3aa, 0.44);
  fill.position.set(-4.2, 2.2, 5.2);
  fill.target.position.set(0, 1.0, 0.4);
  scene.add(fill, fill.target);

  const bounce = new THREE.DirectionalLight(0xffd8b0, 0.22);
  bounce.position.set(0.5, -1.5, 2.0);
  bounce.target.position.set(0, 1.0, 0.0);
  scene.add(bounce, bounce.target);

  /* ----------------------------- floor ---------------------------- */
  const floorTex = makeFloorTexture(Math.min(8, renderer.capabilities.getMaxAnisotropy()));
  const floorMat = new THREE.MeshStandardMaterial({
    map: floorTex,
    color: 0xffffff,
    roughness: 0.92,
    metalness: 0.0,
    envMapIntensity: 0.28,
  });
  const floor = new THREE.Mesh(new THREE.CircleGeometry(12, 96), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = 0;
  floor.receiveShadow = true;
  floor.name = 'arena-floor';
  scene.add(floor);

  const contact = new THREE.Mesh(
    new THREE.PlaneGeometry(2.3, 3.7),
    new THREE.MeshBasicMaterial({
      map: makeContactShadowTexture(),
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
      toneMapped: false,
    }),
  );
  contact.rotation.x = -Math.PI / 2;
  contact.position.set(0, 0.006, 0.06);
  contact.renderOrder = 1;
  contact.name = 'contact-shadow';
  scene.add(contact);

  /* ----------------------- viewport + presets --------------------- */
  let width = 1, height = 1;
  let currentView = 'hero';
  let autoOrbit = false;
  let tween = null;

  const isCompact = () => width < 880;

  function resolveView(name) {
    const v = VIEWS[name] || VIEWS.hero;
    const pos = v.pos.slice();
    const target = v.target.slice();
    let fov = v.fov;
    if (isCompact()) {
      // portrait / narrow viewports: pull back, widen the lens and bias the
      // subject upward so the bottom controls never cover the hooves
      // (the desktop profile is deliberately off-centre to clear the panel,
      // so re-centre the full body once the panel moves to the bottom)
      if (name === 'profile') target[2] = 0.12;
      const k = clamp(0.72 / (width / height), 1, 1.55);
      const dx = pos[0] - target[0], dy = pos[1] - target[1], dz = pos[2] - target[2];
      const dist = Math.hypot(dx, dy, dz) * (0.85 + 0.35 * k);
      const s = dist / Math.hypot(dx, dy, dz);
      pos[0] = target[0] + dx * s;
      pos[1] = target[1] + dy * s;
      pos[2] = target[2] + dz * s;
      fov = fov + 10 + 4 * (k - 1);
      target[1] -= 0.38 * k;
    }
    return { pos, target, fov };
  }

  function applyViewImmediate(name) {
    const v = resolveView(name);
    camera.position.set(v.pos[0], v.pos[1], v.pos[2]);
    controls.target.set(v.target[0], v.target[1], v.target[2]);
    camera.fov = v.fov;
    camera.updateProjectionMatrix();
    controls.update();
    currentView = name;
    tween = null;
    controls.enabled = true;
  }

  function finishTween() {
    if (!tween) return;
    camera.position.copy(tween.toPos);
    controls.target.copy(tween.toTarget);
    camera.fov = tween.toFov;
    camera.updateProjectionMatrix();
    controls.enabled = true;
    controls.update();
    tween = null;
    currentView = tweenName;
  }
  let tweenName = 'hero';

  function setView(name, immediate = false) {
    if (!VIEWS[name]) return;
    const to = resolveView(name);
    tweenName = name;
    if (immediate || reducedMotion) {
      finishTween();
      applyViewImmediate(name);
      return;
    }
    const fromPos = camera.position.clone();
    const fromTarget = controls.target.clone();
    const s0 = new THREE.Spherical().setFromVector3(fromPos.clone().sub(fromTarget));
    const toTargetV = new THREE.Vector3(to.target[0], to.target[1], to.target[2]);
    const toPosV = new THREE.Vector3(to.pos[0], to.pos[1], to.pos[2]);
    const s1 = new THREE.Spherical().setFromVector3(toPosV.clone().sub(toTargetV));
    let dTheta = s1.theta - s0.theta;
    while (dTheta > Math.PI) dTheta -= TAU;
    while (dTheta < -Math.PI) dTheta += TAU;
    tween = {
      t: 0, dur: 1.0,
      fromPos, fromTarget, fromFov: camera.fov,
      fromSph: s0, dTheta, toSph: s1, toTarget: toTargetV, toPos: toPosV, toFov: to.fov,
    };
    controls.enabled = false;
    currentView = name;
  }

  function cancelTweenToUser() {
    if (!tween) return;
    finishTween();
  }
  // Capture phase so a drag started during a camera tween snaps the tween
  // finished and re-enables the controls BEFORE OrbitControls sees the
  // pointerdown; otherwise the first drag would be swallowed.
  let pointerHeld = false;
  canvas.addEventListener('pointerdown', () => {
    if (tween) finishTween();
    pointerHeld = true;
  }, { passive: true, capture: true });
  window.addEventListener('pointerup', () => { pointerHeld = false; }, { passive: true });
  window.addEventListener('pointercancel', () => { pointerHeld = false; }, { passive: true });
  canvas.addEventListener('wheel', () => { if (tween) finishTween(); }, { passive: true, capture: true });

  function setAutoOrbit(v) {
    autoOrbit = !!v;
  }

  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ?? false;

  function resize() {
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    width = w; height = h;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', () => setTimeout(resize, 80));
  resize();

  const _orbitOffset = new THREE.Vector3();
  const _upAxis = new THREE.Vector3(0, 1, 0);

  function update(dt, rawDt = dt) {
    if (tween) {
      tween.t = Math.min(1, tween.t + dt / tween.dur);
      const k = easeInOutCubic(tween.t);
      const target = new THREE.Vector3().lerpVectors(tween.fromTarget, tween.toTarget, k);
      const theta = tween.fromSph.theta + tween.dTheta * k;
      const phi = lerp(tween.fromSph.phi, tween.toSph.phi, k);
      const radius = Math.exp(lerp(Math.log(tween.fromSph.radius), Math.log(tween.toSph.radius), k));
      const sph = new THREE.Spherical(radius, phi, theta);
      const pos = new THREE.Vector3().setFromSpherical(sph).add(target);
      camera.position.copy(pos);
      controls.target.copy(target);
      camera.fov = lerp(tween.fromFov, tween.toFov, k);
      camera.updateProjectionMatrix();
      if (tween.t >= 1) {
        tween = null;
        controls.enabled = true;
        controls.update();
      }
    } else {
      if (autoOrbit && !pointerHeld) {
        // Real-time spin capped at 0.25 s per frame so a stalled tab or a
        // slow software frame still turns smoothly instead of stalling or
        // jumping a large angle at once.
        const step = AUTO_ORBIT_RATE * Math.min(rawDt, 0.25);
        _orbitOffset.copy(camera.position).sub(controls.target).applyAxisAngle(_upAxis, step);
        camera.position.copy(controls.target).add(_orbitOffset);
      }
      controls.update(dt);
    }
  }

  function render() {
    renderer.render(scene, camera);
  }

  function captureBlob() {
    renderer.render(scene, camera);
    // Synchronous readback straight after the draw call: unlike toBlob() it
    // does not wait on the compositor, so snapshots work even when frames
    // are slow or the tab is in the background.
    const dataUrl = canvas.toDataURL('image/png');
    const b64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return Promise.resolve(new Blob([bytes], { type: 'image/png' }));
  }

  // Start at hero immediately; the first resize may have changed the resolveView result.
  applyViewImmediate('hero');

  return {
    renderer, scene, camera, controls, key, rim, fill, hemi,
    floor, contact,
    update, render, resize, captureBlob,
    setView, setAutoOrbit, resolveView,
    finishTween,
    get currentView() { return currentView; },
    get isAutoOrbit() { return autoOrbit; },
    get isCompact() { return isCompact(); },
    get size() { return { width, height }; },
  };
}
