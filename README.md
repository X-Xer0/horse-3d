# Horse 3D — production site

One free static website that renders **one selected builder's 3D horse model
full-screen**. Two original builds ship today:

| Picker name | Folder | Builder |
|---|---|---|
| **Aurelia** (default) | `muse-ember-1.1/` | Muse Ember 1.1 — procedural meadow horse, 5 gaits/coats, 4 environments |
| **EQUUS** | `deepseek-v4.1-flash-1214/` | DeepSeek V4.1 Flash — SDF-sculpted, skinned studio horse |

The picker (`index.html` + `assets/shell.*`) sits in a slim top bar; the
selected model fills the rest of the viewport. **Only the selected model's
files are downloaded** — switching models never fetches the other build.
Selection is durable three ways, in priority order: shared `?model=<id>` URL
→ this visitor's last choice (`localStorage`) → operator-featured model
(Cloudflare Durable Object, see below) → `models.json` default. Back/Forward
step through model choices.

## Run / deploy

```bash
npm run build            # deterministic dist/ (no installs, no network)
npm run verify           # CSP/importmap/asset/manifest checks
npm run serve            # build + python3 -m http.server 8000 --directory dist
```

- **Live (free): GitHub Pages** via `.github/workflows/deploy.yml` — every
  push to `main` rebuilds `dist/` and publishes it. $0 hosting, HTTPS, CDN.
- **Cloudflare Worker (free tier, ready to deploy):** `npm run deploy:cf`.
  Adds the response headers GitHub Pages cannot set (header CSP with
  `frame-ancestors`, HSTS, cache policy) and the Durable Object described
  below. Until you run it with your Cloudflare login, Pages serves the site
  with the same policies delivered as `<meta>` CSP (except frame-ancestors,
  which only headers can enforce).

## Adding a new model (the only routine change)

1. Drop the model's folder at the repo root (e.g. `some-model-2.0/`). Its
   internal relative paths (`./vendor/...`, `./assets/...`) must work as-is —
   the shipped builds already do.
2. Add one entry to `models.json`: `id`, `name`, `builder`, `description`,
   `path` (folder name), `entry` (usually `index.html`), and `exclude` for
   dev-only files (the universal exclusions are `node_modules/**`, `.DS_Store`).
3. `npm run build && npm run verify`. The picker, CSP hashes, shared-vendor
   dedupe, `_headers`, noscript links and worker policies all regenerate
   from the registry. No other code changes.

Keep the model's own folder self-contained: that is the whole contract.

## How production differs from the source folders

Source folders are **never modified** by the build (verify with
`dist/manifest.json` hashes; originals are byte-identical). `tools/build.mjs`
assembles `dist/` and only there:

- **Excludes dev-only files** — `preview.html` (its `?src=` fetches an
  arbitrary URL; dev tool only), `tools/`, `node_modules/` (local Playwright
  symlinks), READMEs, `package.json`.
- **Dedupes shared vendor code** — files under a model's `vendor/` that are
  byte-identical across models (today: `three.module.js` r160) are published
  once at `/vendor/` and import maps are rewritten; a switch then costs no
  second 1.3 MB download. Layouts/hashes are machine-checked by
  `tools/verify.mjs`.
- **Self-hosts Aurelia's fonts** — Fraunces/Instrument Sans (latin subset,
  OFL, in `muse-ember-1.1/vendor/fonts/`) replace the Google Fonts links, so
  production makes **zero third-party requests** and works offline.
- **Injects a hash-based CSP `<meta>`** into each model page (SHA-256 of its
  exact inline script blocks; `object-src`/`worker-src 'none'`, `connect-src
  'self'`, …). The same policies are generated into `worker/csp.js` for the
  Worker header layer.
- Adds `manifest.json` (SHA-256 per published file, timestamp-free so builds
  are reproducible), `robots.txt`, `.well-known/security.txt`, `_headers`.

Model code, geometry, gaits, coats and rendering settings are untouched —
build only packages them. EQUUS's `horse.bin` (68 194 verts, EQH1 v2) is
copied verbatim and integrity-checked.

## Cost (why this is ~free, and far cheaper than hosting both models)

- Hosting: $0 (GitHub Pages / Cloudflare free tier). No server processes, no
  database, no per-request compute on Pages; on Cloudflare the Worker is a
  stateless edge function and static assets are cache-served.
- Bandwidth: first visit loads shell (~11 KiB) + **one** model
  (Aurelia ≈ 0.22 MiB published, EQUUS ≈ 3.0 MiB) instead of both
  (4.5 MiB) — the unselected build is never fetched. Shared `three.module.js`
  downloads once across switches. Repeat visits are served from CDN/browser
  cache (`stale-while-revalidate` on the Worker; Pages CDN caching otherwise).
- The Durable Object is touched only when the operator changes the featured
  model, plus at most one cached read per isolate per 30 s (Worker-injected
  `<meta>`, no client request). There is no per-visitor server state.

## Durable functions (Cloudflare Worker + Durable Object)

`worker/src/index.js` is the durable edge layer; `worker/csp.js` is generated
by the build (commit it; the verifier fails if it goes stale).

- `ModelConfig` Durable Object stores one key (`defaultModel`) in durable
  storage. `GET /api/config` is public/read-only. `PUT /api/config` (set the
  featured model) is **disabled unless `ADMIN_TOKEN` is set as a Worker
  secret**, requires it as a Bearer token (constant-time compare), and
  validates the id against `models.json`:
  `curl -X PUT …/api/config -H "Authorization: Bearer $ADMIN_TOKEN" -d '{"defaultModel":"equus"}'`
- The Worker injects the featured id into the shell as
  `<meta name="featured-model">`; push a deploy and the setting survives
  because it lives in the DO, not in code. Everywhere the Worker isn't
  running, this quietly falls back to the registry default.

A DO-per-visitor design was deliberately avoided: there is no account or
session state to store, and a single global object serializing all traffic
would add cost/latency for zero benefit. The registry file in git is the
durable source of truth for everything else.

## Security posture

See `SECURITY.md`. Headlines: no third-party requests, hash-based CSP,
dev-only preview excluded, no symlinks published (build fails rather than
follow one), zero npm dependencies in the production path, secrets only via
Worker secret env (never committed; `.dev.vars` is gitignored).

## Layout

```
index.html  assets/shell.*     production shell (picker + stage)
models.json                    model registry — the one file to edit per new model
tools/build.mjs                deterministic dist/ assembler (Node stdlib only)
tools/verify.mjs               production checks (exit 1 on any failure)
worker/src/index.js            Cloudflare Worker + ModelConfig Durable Object
worker/csp.js                  GENERATED policies (by build.mjs)
wrangler.toml                  Cloudflare deployment config
muse-ember-1.1/                Aurelia build (source, untouched)
deepseek-v4.1-flash-1214/      EQUUS build (source, untouched; preview.html is dev-only)
dist/                          build output (gitignored)
```
