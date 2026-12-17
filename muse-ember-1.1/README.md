# Aurelia — Interactive 3D Horse (Three.js)

A realistic, interactive 3D horse built with Three.js in a single page.
The horse is **procedurally sculpted in code** — deformed sphere barrel,
tapered-tube neck, sculpted head, lathed legs with knee/hock/fetlock joints,
individual mane locks, forelock strands and a multi-strand tail — wearing a
canvas-generated hair texture, in a golden-hour meadow with a streaming
grass/rock/fence world, soft shadows and hoof dust.

## Run it

Serve the folder over HTTP (ES modules do not load from `file://`):

```bash
cd horse-3d
python3 -m http.server 8000
# open http://localhost:8000/
```

Three.js 0.160.0 is vendored in `vendor/` (`three.module.js`,
`OrbitControls.js`), so the scene itself needs no CDN. Fonts degrade
gracefully to Georgia/system sans if Google Fonts is unreachable.

## Interactions

| Control | What it does |
|---|---|
| Drag / scroll / pinch | Orbit, zoom the camera (damped OrbitControls) |
| **Stand · Walk · Trot · Gallop** buttons, or keys `1`–`4` | Gait. Poses are weighted-blended, so transitions never pop. Walk is a 4-beat lateral sequence, trot has diagonal pairs, gallop has a suspension phase with body pitch |
| Tempo slider (0.6×–1.4×) | Scales stride frequency and ground speed together |
| Coat swatches (right) | Bay (black points), Chestnut, Black, Dapple grey, Palomino (cream mane/tail) — coat, points, mane and hooves all change |
| Hero / Profile / Portrait / Top | Animated camera presets (cancelled instantly if you drag) |
| Pause / `Space` | Freezes gait, world motion and the odometer (breathing and ear flicks continue) |
| Slow motion | Plays gait and world at 0.35× — handy for inspecting footfalls |
| Turntable | Auto-rotates the camera |
| Hover the horse | Identifies the feature (eye, ear, mane, hoof, …) |
| Click a feature | Pins an anatomy note in the top-right card with a pulsing marker; clicking the head also triggers a head shake |

Live readout (bottom-left) shows gait, speed in km/h and distance travelled.
Idle behaviour includes breathing, slow head turns, ear flicks and tail swishes.

## v2 — benchmarked against the Bun.dev "Equus" demo

The rival demo at bun.dev was run live, screenshotted and exercised
(gaits, coats, three environments, portrait, zoom, auto-orbit, reset,
speed menu, save-photo). v2 closes its lead and adds differentiators:

- **Anatomy pass**: raised, longer-legged frame; longer arched neck;
  longer, straighter face with eyelid ridges, darker muzzle cap and
  comma nostrils; continuous sculpted mane-ridge over strand locks;
  fuller tail; muscular shoulder/hindquarter bulges; legs textured with
  a coat-to-points gradient (dark points fade in below the knee, as on
  the rival's grey); bigger hooves.
- **Five gaits**: Idle, Walk, Trot, **Canter** (the rival stops at
  canter), Gallop — with phase-shifted knee/hock folding.
- **Four environments**: Meadow (streaming world), Highlands (sand +
  dunes), Daylight studio and Dark studio (seamless cycloramas),
  switched from the top-right menu with matching light/fog/exposure.
- **Rival-parity chrome**: minimal dark dock with pictogram gait
  buttons, coat pill, camera rail (zoom ±, portrait, views menu,
  auto-orbit, reset), **Save photo** (`Aurelia-<Coat>-<gait>.png`),
  **Fullscreen**, speed presets (0.25×–2×) plus a fine tempo slider,
  arrow-key orbiting, `R` reset, double-click portrait.
- **Kept differentiators**: clickable anatomy explorer with pinned
  notes and head-shake, live speed/distance readout, hoof dust,
  five coats (rival: four), ear flicks and breathing.

Honest remaining gap: the rival's sculpt has finer muscle/skin detail
in extreme close-up (veins, skin folds). Aurelia v2 matches it on
features, gaits, environments and interaction breadth.

## Layout

- `index.html` — the whole app (UI, CSS, scene, horse, gaits, environment)
- `vendor/three.module.js`, `vendor/OrbitControls.js` — pinned Three.js build

## Verification performed

Served over HTTP and driven in a real browser: zero console errors; syntax
checked with `node --check`; screenshots inspected for the idle hero pose,
portrait close-up, top view, and frozen walk/trot/gallop strides; gait
buttons, keyboard shortcuts, tempo slider, slow-motion, turntable, coat
changes, camera presets and anatomy raycast clicks all exercised
programmatically and confirmed via DOM state and the live readout.
