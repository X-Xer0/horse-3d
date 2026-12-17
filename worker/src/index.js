/* Cloudflare Worker: durable edge layer for the production site.
 *
 * - Serves the static dist/ build via the ASSETS binding (Workers Static Assets).
 * - Adds the security headers GitHub Pages cannot set (real CSP header with
 *   frame-ancestors, HSTS, nosniff, Permissions-Policy, COOP).
 * - Durable Object `ModelConfig` durably stores the operator's featured
 *   model across deploys. GET /api/config is public and read-only; PUT is
 *   disabled unless ADMIN_TOKEN is set and requires it as a Bearer token.
 *   The shell treats any failure/404 as "no featured model", so the site
 *   works unchanged on hosts without this Worker.
 *
 * Deploy (free tier):  npm run deploy:cf   (after `wrangler secret put ADMIN_TOKEN`)
 */

import { SHELL_POLICY, MODEL_POLICIES } from '../csp.js';

const SECURITY = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), fullscreen=(self)',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
};

function cacheControl(pathname) {
  if (/\.(html|json)$/.test(pathname) || pathname === '/')
    return 'public, max-age=0, must-revalidate';
  if (/\.(js|css|woff2|bin)$/.test(pathname))
    return 'public, max-age=86400, stale-while-revalidate=604800';
  return 'public, max-age=3600, stale-while-revalidate=86400';
}

function policyFor(pathname) {
  for (const [prefix, policy] of Object.entries(MODEL_POLICIES))
    if (pathname === '/' + prefix || pathname.startsWith('/' + prefix + '/')) return policy;
  return SHELL_POLICY;
}

async function timingSafeEqual(a, b) {
  const enc = new TextEncoder();
  const [ba, bb] = [enc.encode(a), enc.encode(b)];
  const ha = await crypto.subtle.digest('SHA-256', ba);
  const hb = await crypto.subtle.digest('SHA-256', bb);
  let diff = ba.length ^ bb.length;
  for (let i = 0; i < ha.byteLength; i++) diff |= ha[i] ^ hb[i];
  return diff === 0;
}

let featuredCache = null;

const json = (obj, status = 200, extra = {}) =>
  new Response(JSON.stringify(obj), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...extra },
  });

/** Durable featured-model setting. One object, one key — writes are rare
 *  (operator only), reads are served through the Worker's short cache. */
export class ModelConfig {
  constructor(ctx) {
    this.storage = ctx.storage;
  }
  async fetch(request) {
    const url = new URL(request.url);
    if (request.method === 'GET') {
      const defaultModel = (await this.storage.get('defaultModel')) ?? null;
      return json({ defaultModel });
    }
    if (request.method === 'PUT') {
      let body;
      try { body = await request.json(); } catch { return json({ error: 'invalid json' }, 400); }
      if (typeof body?.defaultModel !== 'string' || !/^[a-z0-9][a-z0-9-]*$/.test(body.defaultModel))
        return json({ error: 'defaultModel must be a model id' }, 400);
      await this.storage.put('defaultModel', body.defaultModel);
      return json({ defaultModel: body.defaultModel });
    }
    return json({ error: 'method not allowed' }, 405);
  }
}

async function registryIds(env, request) {
  const res = await env.ASSETS.fetch(new Request(new URL('/models.json', request.url)));
  if (!res.ok) return new Set();
  const data = await res.json().catch(() => null);
  return new Set((data?.models || []).map((m) => m.id));
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === '/api/config') {
      if (request.method === 'GET') {
        if (!env.MODEL_CONFIG) return json({ defaultModel: null });
        const stub = env.MODEL_CONFIG.get(env.MODEL_CONFIG.idFromName('global'));
        const res = await stub.fetch(new Request('https://do/api/config'));
        return new Response(res.body, {
          status: res.status,
          headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=30' },
        });
      }
      if (request.method === 'PUT') {
        if (!env.MODEL_CONFIG || !env.ADMIN_TOKEN)
          return json({ error: 'disabled: set ADMIN_TOKEN secret' }, 503);
        const bearer = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
        if (!bearer || !(await timingSafeEqual(bearer, env.ADMIN_TOKEN)))
          return json({ error: 'unauthorized' }, 401);
        const body = await request.clone().json().catch(() => null);
        const ids = await registryIds(env, request);
        if (!body || !ids.has(body.defaultModel))
          return json({ error: 'defaultModel is not in models.json' }, 400);
        const stub = env.MODEL_CONFIG.get(env.MODEL_CONFIG.idFromName('global'));
        return stub.fetch(new Request('https://do/api/config', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ defaultModel: body.defaultModel }),
        }));
      }
      return json({ error: 'method not allowed' }, 405);
    }

    const res = await env.ASSETS.fetch(request);
    if (!res.ok) return res;

    /* Inject the Durable Object's featured model into the shell page.
       In-isolate cache (30 s) keeps DO reads near zero. */
    if ((url.pathname === '/' || url.pathname === '/index.html') && env.MODEL_CONFIG) {
      const now = Date.now();
      if (!featuredCache || now - featuredCache.at > 30000) {
        let value = null;
        try {
          const stub = env.MODEL_CONFIG.get(env.MODEL_CONFIG.idFromName('global'));
          const r = await stub.fetch(new Request('https://do/api/config'));
          value = (await r.json().catch(() => null))?.defaultModel ?? null;
        } catch { value = null; }
        featuredCache = { value, at: now };
      }
      if (featuredCache.value && /^[a-z0-9][a-z0-9-]*$/.test(featuredCache.value)) {
        const html = (await res.clone().text()).replace('</head>',
          `<meta name="featured-model" content="${featuredCache.value}">\n</head>`);
        const headers = new Headers(res.headers);
        headers.set('Content-Security-Policy', SHELL_POLICY);
        for (const [k, v] of Object.entries(SECURITY)) headers.set(k, v);
        headers.set('Cache-Control', 'public, max-age=0, must-revalidate');
        return new Response(html, { status: 200, headers });
      }
    }

    const headers = new Headers(res.headers);
    headers.set('Content-Security-Policy', policyFor(url.pathname));
    for (const [k, v] of Object.entries(SECURITY)) headers.set(k, v);
    headers.set('Cache-Control', cacheControl(url.pathname));
    return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
  },
};
