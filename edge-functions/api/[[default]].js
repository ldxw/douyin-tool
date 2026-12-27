// EdgeOne Makers (international) edge function entry. The whole API pipeline lives
// in ./core/api.js; this binding only supplies Makers' cache namespace and the
// client IP exposed on context.request.eo.
//
// Route: edge-functions/api/[[default]].js catches every /api/* path with any
// depth (e.g. /api/ks/photo, /api/live/messages). Relative imports are inlined
// by the EdgeOne CLI's esbuild step at build time.
import { createApi } from '../../src/core/api.js';
import { runtimeSiteConfig } from '../../src/site-config.js';

// The Makers edge-function cache is a separate space from the site cache. Using
// a named namespace keeps our reads/writes away from the CDN's default cache
// (where put/delete are forbidden).
const CACHE_NAMESPACE = 'douyin-tool';
const CACHE_HOST = 'https://cache.douyin-tool.local';
const cacheRequest = (key) => new Request(`${CACHE_HOST}/${encodeURIComponent(key)}`, { method: 'GET' });

let cachePromise = null;
const getCache = () => {
  if (!cachePromise) cachePromise = caches.open(CACHE_NAMESPACE);
  return cachePromise;
};

const eoCache = {
  async read(key) {
    const store = await getCache();
    try {
      const hit = await store.match(cacheRequest(key));
      return hit ? await hit.json() : null;
    } catch {
      // An expired entry surfaces as a 504 from match(); clear it so the next
      // write lands on a clean slot.
      try { await store.delete(cacheRequest(key)); } catch { /* ignore */ }
      return null;
    }
  },
  async write(key, data, ttl) {
    const store = await getCache();
    const res = new Response(JSON.stringify(data), {
      status: 200,
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': `public, max-age=${ttl}`,
      },
    });
    await store.put(cacheRequest(key), res);
  },
  async remove(key) {
    const store = await getCache();
    await store.delete(cacheRequest(key));
  },
};

const api = createApi({
  cache: eoCache,
  clientIp: (request) => request.eo?.clientIp || 'local',
});

export default function onRequest(context) {
  const { request } = context;
  const pathname = new URL(request.url).pathname;
  const waitUntil = (p) => context.waitUntil(p);
  const config = runtimeSiteConfig(context.env, context);
  return api.handleApi(request, waitUntil, config, context.env).catch((err) => api.handleError(err, pathname));
}
