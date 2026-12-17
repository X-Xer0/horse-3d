#!/usr/bin/env node
/* Deterministic production build. Node standard library only — no installs,
   no network, no timestamps in any output artifact.
 *
 *   node tools/build.mjs
 *
 * Reads models.json, assembles dist/ from the untouched source models,
 * dedupes byte-identical vendor files into a shared /vendor, self-hosts
 * Aurelia's fonts, injects a hash-based CSP meta tag into each model page,
 * regenerates worker/csp.js, and writes dist/manifest.json (SHA-256 of
 * every published file) for supply-chain verification.
 * Adding a model = drop its folder in the repo + one models.json entry. */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const REPO_URL = 'https://github.com/X-Xer0/horse-3d';
const UNIVERSAL_EXCLUDES = ['node_modules/**', '.DS_Store'];
const ID_RE = /^[a-z0-9][a-z0-9-]*$/;

const fail = (msg) => { console.error(`build: ${msg}`); process.exit(1); };
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest();
const sha256hex = (buf) => sha256(buf).toString('hex');
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const toPosix = (p) => p.split(path.sep).join('/');

/* ---------- globs (support: dir-glob, ext-glob, plain paths) ---------- */
function globToRegExp(glob) {
  let re = '^';
  for (let i = 0; i < glob.length; i++) {
    if (glob.startsWith('**/', i)) { re += '(?:.*/)?'; i += 2; }
    else if (glob.startsWith('**', i)) { re += '.*'; i += 1; }
    else if (glob[i] === '*') re += '[^/]*';
    else if (glob[i] === '?') re += '[^/]';
    else re += glob[i].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(re + '$');
}
const matchAny = (patterns, rel) => patterns.some((p) => globToRegExp(p).test(rel));

/* ---------- registry validation ---------- */
const registry = readJson(path.join(ROOT, 'models.json'));
if (registry.version !== 1 || !Array.isArray(registry.models) || !registry.models.length)
  fail('models.json: expected {version:1, models:[...]}');
const seen = new Set();
for (const m of registry.models) {
  if (!ID_RE.test(m.id || '')) fail(`models.json: bad id "${m.id}"`);
  if (seen.has(m.id)) fail(`models.json: duplicate id "${m.id}"`);
  seen.add(m.id);
  if (!m.path || m.path.split('/').length !== 1 || m.path === '.' || m.path.includes('..'))
    fail(`models.json: ${m.id} path must be a single folder name`);
  if (!m.entry || m.entry.startsWith('/') || m.entry.includes('..'))
    fail(`models.json: ${m.id} bad entry`);
  const entryFile = path.join(ROOT, m.path, m.entry);
  if (!fs.existsSync(path.join(ROOT, m.path)) || !fs.existsSync(entryFile))
    fail(`models.json: ${m.id} entry not found at ${m.path}/${m.entry}`);
}
if (!seen.has(registry.defaultModel)) fail('models.json: defaultModel is not a model id');

/* ---------- walk (no symlink following, ever) ---------- */
function walk(dir, base = dir, out = [], excludes = []) {
  for (const name of fs.readdirSync(dir).sort()) {
    const full = path.join(dir, name);
    const rel = toPosix(path.relative(base, full));
    if (excludes.length && matchAny(excludes, rel)) continue;
    const st = fs.lstatSync(full);
    if (st.isSymbolicLink())
      fail(`refusing to publish symlink: ${toPosix(path.relative(ROOT, full))}`);
    if (st.isDirectory()) walk(full, base, out, excludes);
    else if (st.isFile()) out.push(rel);
    else fail(`unusual file type: ${full}`);
  }
  return out;
}

/* ---------- shared-vendor detection (byte-identical files) ---------- */
const modelFiles = new Map(); // id -> [relPath]
for (const m of registry.models) {
  const srcDir = path.join(ROOT, m.path);
  const excludes = [...UNIVERSAL_EXCLUDES, ...(m.exclude || [])];
  modelFiles.set(m.id, walk(srcDir, srcDir, [], excludes));
}
const vendorHash = new Map(); // relPath under vendor/ -> Map(hash -> Set(modelId))
for (const m of registry.models) {
  for (const rel of modelFiles.get(m.id)) {
    if (!rel.startsWith('vendor/')) continue;
    const h = sha256hex(fs.readFileSync(path.join(ROOT, m.path, rel)));
    if (!vendorHash.has(rel)) vendorHash.set(rel, new Map());
    const byHash = vendorHash.get(rel);
    if (!byHash.has(h)) byHash.set(h, new Set());
    byHash.get(h).add(m.id);
  }
}
const sharedVendor = new Map(); // relPath -> hash
for (const [rel, byHash] of vendorHash)
  for (const [h, ids] of byHash)
    if (ids.size >= 2) sharedVendor.set(rel, h);
const isShared = (rel) => sharedVendor.has(rel);

/* ---------- assemble dist ---------- */
fs.rmSync(DIST, { recursive: true, force: true });
fs.mkdirSync(path.join(DIST, 'assets'), { recursive: true });
for (const f of ['index.html', 'models.json', 'assets/shell.css', 'assets/shell.js'])
  fs.copyFileSync(path.join(ROOT, f), path.join(DIST, f));

for (const m of registry.models) {
  const destDir = path.join(DIST, m.path);
  for (const rel of modelFiles.get(m.id)) {
    const shared = rel.startsWith('vendor/') && isShared(rel);
    const to = shared ? path.join(DIST, rel) : path.join(destDir, rel);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(path.join(ROOT, m.path, rel), to);
  }
}

/* ---------- dist transforms (copies only; sources stay byte-identical) ---------- */
const TEXT_RE = /\.(html|js|mjs|css|json)$/;
function rewriteModel(m) {
  const entryPath = path.join(DIST, m.path, m.entry);
  let html = fs.readFileSync(entryPath, 'utf8');

  /* Self-hosted fonts: swap the Google Fonts <link> for the vendored subset
     when the model ships one (vendor/fonts/fonts.css). */
  if (fs.existsSync(path.join(DIST, m.path, 'vendor/fonts/fonts.css'))) {
    html = html
      .replace(/<link[^>]*fonts\.googleapis\.com[^>]*>\s*/g, '')
      .replace(/<link[^>]*fonts\.gstatic\.com[^>]*>\s*/g, '');
    if (!html.includes('vendor/fonts/fonts.css'))
      html = html.replace('</head>', '<link rel="stylesheet" href="./vendor/fonts/fonts.css">\n</head>');
  }

  /* Point import maps (and any ./vendor/ references) at the shared copy. */
  html = html.replace(/(\.\/vendor\/)([^\s"'`)<]+)/g, (whole, _p, rest) => {
    const rel = 'vendor/' + rest;
    return [...sharedVendor.keys()].some((s) => s === rel || s.startsWith(rel)) ? '../' + rel : whole;
  });
  fs.writeFileSync(entryPath, html);

  /* Same rewrite inside the model's own JS/CSS (import maps normally cover
     it; this keeps any literal ./vendor/ reference honest). */
  for (const rel of modelFiles.get(m.id)) {
    if (rel.startsWith('vendor/') || !TEXT_RE.test(rel) || rel === m.entry) continue;
    const p = path.join(DIST, m.path, rel);
    if (!fs.existsSync(p)) continue;
    let t = fs.readFileSync(p, 'utf8');
    const next = t.replace(/(\.\/vendor\/)([^\s"'`)<]+)/g, (whole, _p, rest) => {
      const r = 'vendor/' + rest;
      return [...sharedVendor.keys()].some((s) => s === r || s.startsWith(r)) ? '../' + r : whole;
    });
    if (next !== t) fs.writeFileSync(p, next);
  }
}
for (const m of registry.models) rewriteModel(m);

/* ---------- CSP per model (hashes of the exact inline blocks) ---------- */
function inlineHashes(html, tag) {
  const re = new RegExp(`<${tag}(?![^>]*\\bsrc=)[^>]*>([\\s\\S]*?)</${tag}>`, 'gi');
  return [...html.matchAll(re)].map((x) => `'sha256-${sha256(Buffer.from(x[1], 'utf8')).toString('base64')}'`);
}
function policyFor(html, header) {
  const scripts = inlineHashes(html, 'script');
  const parts = [
    `default-src 'self'`,
    `script-src 'self'${scripts.length ? ' ' + scripts.join(' ') : ''}`,
    `style-src 'self' 'unsafe-inline'`,
    `img-src 'self' data: blob:`,
    `font-src 'self' data:`,
    `connect-src 'self'`,
    `media-src 'none'`,
    `worker-src 'none'`,
    `object-src 'none'`,
    `base-uri 'self'`,
    `form-action 'self'`,
  ];
  if (header) parts.push(`frame-ancestors 'self'`, 'upgrade-insecure-requests');
  return parts.join('; ') + ';';
}
const modelPolicies = {}; // path -> header policy (for the Worker)
for (const m of registry.models) {
  const entryPath = path.join(DIST, m.path, m.entry);
  const html = fs.readFileSync(entryPath, 'utf8');
  const meta = policyFor(html, false);
  modelPolicies[m.path] = policyFor(html, true);
  const withMeta = html.includes('<meta charset')
    ? html.replace(/(<meta charset[^>]*>)/i, `$1\n<meta http-equiv="Content-Security-Policy" content="${meta}">`)
    : html.replace('</head>', `<meta http-equiv="Content-Security-Policy" content="${meta}">\n</head>`);
  if (withMeta === html) fail(`${m.id}: could not inject CSP meta`);
  fs.writeFileSync(entryPath, withMeta);
}

/* Shell (picker) header policy: no inline script/style blocks by construction. */
const SHELL_POLICY_HEADER =
  `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; ` +
  `font-src 'self' data:; connect-src 'self'; frame-src 'self'; media-src 'none'; worker-src 'none'; ` +
  `object-src 'none'; base-uri 'self'; form-action 'none'; frame-ancestors 'self'; upgrade-insecure-requests;`;
const SHELL_POLICY_META = SHELL_POLICY_HEADER.replace(`; frame-ancestors 'self'; upgrade-insecure-requests`, '');

/* Noscript links in the shell, generated from the registry. */
{
  const p = path.join(DIST, 'index.html');
  let html = fs.readFileSync(p, 'utf8');
  const links = registry.models
    .map((m) => `    <p><a href="./${m.path}/${m.entry}">${m.name}</a> — ${m.builder}</p>`)
    .join('\n');
  html = html.replace('    <!-- model-links -->', links);
  /* Keep the built shell's meta CSP identical to the generated header policy. */
  html = html.replace(/content="default-src 'self'; script-src 'self';[^"]*"/,
    `content="${SHELL_POLICY_META}"`);
  fs.writeFileSync(p, html);
}

/* Worker policy module (committed; verify.mjs checks it stays fresh). */
const cspModule =
  `/* GENERATED by tools/build.mjs — do not edit by hand. */\n` +
  `export const SHELL_POLICY = ${JSON.stringify(SHELL_POLICY_HEADER)};\n` +
  `export const MODEL_POLICIES = ${JSON.stringify(modelPolicies, null, 2)};\n`;
fs.writeFileSync(path.join(ROOT, 'worker/csp.js'), cspModule);

/* ---------- static-host extras ---------- */
fs.mkdirSync(path.join(DIST, '.well-known'), { recursive: true });
fs.writeFileSync(path.join(DIST, '.well-known/security.txt'),
  `Contact: ${REPO_URL}/security/advisories/new\n` +
  `Expires: 2028-01-01T00:00:00Z\n` +
  `Preferred-Languages: en\n`);
fs.writeFileSync(path.join(DIST, 'robots.txt'), 'User-agent: *\nAllow: /\n');

/* Netlify / Cloudflare-Pages style headers (GitHub Pages ignores this file;
   the Cloudflare Worker in worker/ is the canonical header layer there). */
{
  const lines = ['/*', '  X-Content-Type-Options: nosniff', '  Referrer-Policy: strict-origin-when-cross-origin', ''];
  for (const [p, pol] of Object.entries(modelPolicies))
    lines.push(`/${p}/*`, `  Content-Security-Policy: ${pol}`, '');
  lines.push('/*.html', `  Content-Security-Policy: ${SHELL_POLICY_HEADER}`, '');
  fs.writeFileSync(path.join(DIST, '_headers'), lines.join('\n'));
}

/* ---------- manifest (sorted, timestamp-free => reproducible) ---------- */
{
  const files = {};
  for (const rel of walk(DIST)) files[rel] = sha256hex(fs.readFileSync(path.join(DIST, rel)));
  fs.writeFileSync(path.join(DIST, 'manifest.json'),
    JSON.stringify({ algorithm: 'sha256', files }, null, 2) + '\n');
}

/* ---------- report ---------- */
function dirBytes(dir) {
  let n = 0;
  for (const rel of walk(dir)) n += fs.statSync(path.join(dir, rel)).size;
  return n;
}
console.log('build ok -> dist/');
console.log(`  shell: ${(dirBytes(path.join(DIST, 'assets')) + fs.statSync(path.join(DIST, 'index.html')).size) / 1024 | 0} KiB`);
for (const m of registry.models)
  console.log(`  ${m.id} (${m.path}): ${(dirBytes(path.join(DIST, m.path)) / 1048576).toFixed(2)} MiB`);
if (sharedVendor.size)
  console.log(`  shared vendor files: ${[...sharedVendor.keys()].join(', ')}`);
console.log(`  total dist: ${(dirBytes(DIST) / 1048576).toFixed(2)} MiB`);
