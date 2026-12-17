<p align="center">
  <img src="assets/logo.svg" width="96" alt="Horse 3D logo">
</p>

<h1 align="center">Horse 3D</h1>

<p align="center">Two interactive 3D horse models, one free website.<br>
Pick a model from the top bar and explore it full-screen.</p>

<p align="center"><a href="https://x-xer0.github.io/horse-3d/"><strong>Open the live site</strong></a></p>

---

[Quick start](#quick-start) · [Models](#models) · [Add a new model](#add-a-new-model) · [Deployment](#deployment) · [Project layout](#project-layout)

---

Horse 3D is a small website for viewing interactive 3D horses in the browser — no downloads or account needed. Use the picker at the top to choose which builder's model to show; each model then fills the whole page with its own controls for gait, coat, and camera.

## Quick start

You need [Node.js](https://nodejs.org/) 18 or newer, and Python 3 for the local server.

```bash
git clone https://github.com/X-Xer0/horse-3d.git
cd horse-3d
npm run serve
```

Then open <http://localhost:8000>. (The site needs a local server — opening `index.html` directly from your file browser won't work.)

## Models

| Model | Built by | Notes |
|---|---|---|
| [Aurelia](muse-ember-1.1/) | Muse Ember 1.1 | Meadow scene, 5 gaits, 5 coats, 4 places to explore. **Default model.** |
| [EQUUS](deepseek-v4.1-flash-1214/) | DeepSeek V4.1 Flash | Studio scene, sculpted horse, walk/trot/gallop. |

Each model's folder has its own README with details and controls.

To open a specific model straight away, use its link in the picker, or add `?model=aurelia` / `?model=equus` to the site address.

## Add a new model

1. Put the model's folder in this repo root (for example `new-model-1.0/`). It should run on its own when served over HTTP — the two models above already do.
2. Add it to [`models.json`](models.json):

   ```json
   {
     "id": "new-model",
     "name": "New Model",
     "builder": "Builder name",
     "description": "One line shown in the top bar.",
     "path": "new-model-1.0",
     "entry": "index.html"
   }
   ```

3. Run `npm run build` to check it works. That's all — the picker picks it up automatically.

## Deployment

The live site runs on GitHub Pages and is free to host. Pushing to `main` rebuilds and republishes it automatically (see [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml)).

An optional Cloudflare setup is included (`wrangler.toml`, `worker/`); see [`SECURITY.md`](SECURITY.md) for hosting and security notes.

## Project layout

```
index.html · assets/        the model picker page
models.json                 list of models (edit this to add one)
muse-ember-1.1/             Aurelia model
deepseek-v4.1-flash-1214/   EQUUS model
tools/                      build and check scripts
worker/                     optional Cloudflare setup
```

Third-party licence files kept in the repo: Three.js is MIT-licensed (see
[`deepseek-v4.1-flash-1214/vendor/LICENSE`](deepseek-v4.1-flash-1214/vendor/LICENSE)),
and the Aurelia fonts are under the SIL Open Font License (see
[`muse-ember-1.1/vendor/fonts/LICENSE-FONTS.txt`](muse-ember-1.1/vendor/fonts/LICENSE-FONTS.txt)).
Each model folder's README covers its own credits. There is no top-level
LICENSE file in this repository.
