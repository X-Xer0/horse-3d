# EQUUS — Interactive 3D Horse

A realistic, fully procedural 3D horse you can inspect, re-coat and set in motion in the
browser. Everything — geometry, skeleton, coats, mane, forelock, tail, eyes, ears, hooves
and whiskers — is generated in code on top of [Three.js r160](https://threejs.org/)
(vendored under `vendor/`). There is no downloaded model, no external texture, no CDN,
no font fetch and no build step: once the folder is served over HTTP it runs offline.

## Quick start

ES modules and the import map need an HTTP origin (`file://` will not work).

```bash
cd deepseek-v4.1-flash-1214
npm run serve            # python3 -m http.server 8080
# open http://localhost:8080/
```

Any static file server works (`npx serve`, nginx, a container…). The app is contained in
`index.html`, `styles.css`, `js/` and `assets/horse.bin`; `vendor/` holds the pinned
Three.js build.

## Controls

| Area | Control | Action |
| --- | --- | --- |
| Stage | Drag / touch-drag | Orbit the camera |
| Stage | Scroll / pinch | Zoom |
| Coat | Swatch row (or focus + `←` `→`) | Bay, Chestnut, Midnight, Dapple Grey, Palomino |
| Camera | Hero · Profile · Head · Rear · Low | Animated camera presets (drag mid-flight to take over) |
| Camera | Reset view / `R` / `H` | Return to the hero 3/4 view |
| Gait | Idle · Walk · Trot · Gallop, `1`–`4` | Switch gait (or click the chip) |
| Gait | Play button / `Space` | Pause and resume all motion |
| Gait | Tempo slider | 0.50× – 1.50× stride speed |
| Top bar | Auto orbit / `O` | Time-based camera orbit around the horse |
| Top bar | Capture PNG / `C` | Saves `equus-<coat>-<view>-<timestamp>.png` of the current canvas |

The layout is responsive: below 860 px the side panel docks above the gait bar, below
520 px the swatches and caption stack, and short landscape phone viewports switch to a
compact overlay. Camera presets automatically pull back and widen on narrow portrait
screens so the full horse stays in frame.

## What is on screen

- **Horse sculpt** — an implicit-surface anatomy (lofted torso, neck and head, smooth-min
  muscle ellipsoids and tapered leg capsules) meshed with surface nets into a 68 194-vertex,
  136 384-triangle shell with baked ambient occlusion (`assets/horse.bin`, 2.80 MB).
- **Skeleton and skinning** — a 27-bone rig (pelvis, spine, chest, neck ×2, head, tail ×5,
  four legs ×4). The body mesh, hooves, tail and mane all use computed linear-blend skin
  weights, so the barrel breathes and the hair follows the neck and tail.
- **Gaits** — analytic kinematics with per-leg two-bone IK: planted hooves stay upright on
  the ground during stance and roll through the toe during swing; the body bobs, pitches
  and nods, the tail swings or streams in the gallop, and the ears flick.
- **Five coats** — Bay, Chestnut, Midnight (blue-black), Dapple Grey (procedural
  dapples and charcoal points) and Palomino; each palette paints points, markings (star,
  blaze, socks/stockings), muzzle, eye rims and hoof horn directly into vertex colours,
  and re-tints the hair, hooves, eyes and ears when switched. Switching is instant because
  each coat's colour layer is cached and warmed in the background after load.
- **Coat surface** — tileable procedural hair-flow normal and roughness maps (generated on
  a canvas at start-up), projected triplanar-style across the body. The normal map is
  faded out along the projection chart contours so the coat has no hard seams.
- **Hair** — a few hundred tapered ribbon strands for the mane, a forelock, and a
  multi-layer tail (under-coat, flowing outer locks and a root tuft tucked inside the
  croup). Each vertex carries a four-float hair parameter used for per-coat re-tinting.
- **Studio** — ACES tone mapping, warm key with soft 2048² shadows, cool rim, fill and
  bounce lights, a `RoomEnvironment` PMREM for specular response, a procedural warm sand
  floor with contact shadow, and a CSS glassmorphic UI.

## Project layout

```
index.html            App shell, import map, loader, panel, dock
styles.css            Theme tokens, glassmorphism, responsive breakpoints
js/
  main.js             UI wiring, keyboard shortcuts, frame loop, capture
  app/
    scene.js          Renderer, lights, floor, camera presets, tweens, orbit, capture
    horse.js          Assembles body, hooves, eyes, ears, hair; coat switching
    asset.js          EQH1 binary mesh loader
    coat.js           Coat palettes, vertex-colour painting, markings
    coatmaps.js       Procedural normal/roughness maps + triplanar UVs + seam mask
    hair.js           Ribbon builder, mane, forelock, tail
    accessories.js    Hooves, eyes, ears, whiskers
    gait.js           Idle / walk / trot / gallop kinematics and leg IK
  horse/
    anatomy.js        SDF of the whole horse (landmarks in metres)
    rig.js            27-bone hierarchy, skin-weight functions
    sdf.js            SDF primitives, smooth-min, surface-nets mesher
assets/
  horse.bin           68k-vertex skinned-ready mesh (EQH1 v2: positions, quantised
                      normals, baked AO, 32-bit indices)
tools/
  build-horse.mjs     Offline generator for assets/horse.bin (Node, no deps)
vendor/
  three.module.js     Three.js r160 (MIT)
  addons/             OrbitControls, RoomEnvironment, BufferGeometryUtils
  LICENSE             Three.js MIT licence text
preview.html          Standalone clay/vertex-colour viewer for the raw mesh
```

## Rebuilding the mesh asset

`assets/horse.bin` is checked in, so the app runs as-is. After editing the anatomy in
`js/horse/anatomy.js` (or the mesher in `js/horse/sdf.js`), regenerate it:

```bash
node tools/build-horse.mjs 0.011 assets/horse.bin     # or: npm run build:asset
```

`0.011` is the voxel edge in metres; the build takes about a minute and prints vertex
count, triangle count and file size. Coarser values (`0.017`) build faster for anatomy
iteration. The runtime reads only the small header and the four arrays in the file —
colour, rig, hair and UI changes never require a rebuild.

`preview.html` (e.g. `http://localhost:8080/preview.html?view=side&mat=clay`) shows the
raw mesh without skinning, useful when checking a new sculpt or looking for holes.

## Notes

- **Requirements** — a WebGL 2 capable browser (current Chrome, Edge, Firefox, Safari).
  No network access is needed at runtime; serve the folder and open it.
- **Performance** — the hero asset is one 68k-vertex skinned draw call plus a handful of
  small hair and accessory meshes, one shadow-casting light and one PMREM environment. It is
  designed for ordinary laptop GPUs and phones; there is no per-frame CPU mesh access
  (all deformation happens in the vertex shader).
- **Colour management** — the renderer works in sRGB output with ACES tone mapping;
  vertex colours, coat palettes and environment maps are authored in sRGB.

## Credits and licence

- Three.js r160 and its addons are © three.js authors, MIT licensed (see
  `vendor/LICENSE`).
- The horse model, rig, animation, coat and hair systems and the application UI in this
  repository are original to this project.
