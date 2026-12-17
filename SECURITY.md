# Security policy — Horse 3D

## Reporting

Report vulnerabilities privately via
<https://github.com/X-Xer0/horse-3d/security/advisories/new>
(or the copy at `/.well-known/security.txt` on the deployed site).
Please do not open public issues for security reports.

## Scope & threat model

This is a static, first-party site: there are no accounts, no user-generated
content, no uploads, and (by design) no third-party runtime requests.
Assets at risk are therefore integrity of the served code/assets and the
operator-only featured-model setting. The browser is the trust boundary;
any same-origin script is trusted — which is why the build's job is to make
sure only the intended bytes are ever served.

## Production hardening (enforced by tools/build.mjs + tools/verify.mjs)

- Zero external runtime URLs in published code (fonts are self-hosted;
  checked by pattern for `href/src/url()/fetch/import` to `http(s):`).
- Hash-based Content-Security-Policy per model (meta on GitHub Pages,
  header on Cloudflare): `default-src 'self'`, inline scripts only by
  SHA-256 of their exact published bytes, `object-src 'none'`,
  `worker-src 'none'`, `connect-src 'self'`, `base-uri 'self'`.
- Dev-only surfaces excluded from `dist/`: EQUUS `preview.html` (it fetches
  an arbitrary `?src=` URL — acceptable locally, never published), `tools/`,
  `node_modules/`. The EQUUS mesh loader parses only the site's own pinned
  `horse.bin`; its header is integrity-checked against file size at build.
- Build refuses to follow symlinks and fails on unusual file types;
  `dist/manifest.json` records a SHA-256 for every published file
  (reproducible, timestamp-free) so published bytes are auditable.
- Vendored Three.js r160 is pinned by hash in the manifest; the identical
  copy shared by both models is published once.
- Cloudflare Worker adds header-only controls GitHub Pages cannot:
  `frame-ancestors 'self'`, HSTS, `X-Content-Type-Options: nosniff`,
  `Referrer-Policy`, `Permissions-Policy` (camera/mic/geolocation/payment/
  usb denied), COOP `same-origin`.
- Durable Object admin endpoint: disabled unless `ADMIN_TOKEN` Worker
  secret is set; Bearer auth with constant-time compare; id validated
  against `models.json`; read endpoint exposes only the featured model id.
  Secrets live in `wrangler secret`/`.dev.vars` (gitignored), never in git.

## Known limitations (accepted, documented)

- On GitHub Pages, `frame-ancestors`/HSTS cannot be set (host limitation) —
  clickjacking protection there relies on the site being hard to embed
  profitably and is fully enforced once deployed behind the Worker.
- `style-src 'unsafe-inline'` is required by Aurelia's inline `style="…"`
  attributes and generated style manipulation; script execution is *not*
  loosened (hashes + `'self'` only). No `eval`/`new Function`/inline event
  handlers exist in either model (grep-verified).
- `innerHTML` uses in EQUUS/Aurelia interpolate only static, in-code icon
  constants — no user input reaches a sink. The shell builds picker buttons
  with `textContent` only, and model ids from URLs are validated against
  the registry before use (never reflected into markup).
- Vendored dependencies are pinned snapshots (Three.js r160), not a live
  CDN; upgrade by replacing `vendor/` and re-running `npm run build`.

## Verification

`npm run build && npm run verify` — exit 0 means: registry valid, dev paths
absent, no fetched external URLs, CSP hashes match published bytes,
import-map targets resolve, `horse.bin` header consistent, manifest hashes
match, `node --check` clean on all published JS.
