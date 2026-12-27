// EdgeOne (Tencent Cloud) site edge-function entry. Same shared pipeline as the
// Workers and Makers entries, wired to the site runtime: addEventListener
// dispatches the fetch event, request.eo exposes the client IP, and the static
// site is served by the site origin itself (passthrough fetch keeps the URL and
// Host intact so the CDN cache / origin fetch path is used).
import { createApi } from '../src/core/api.js';
import { runtimeSiteConfig, injectSiteConfig } from '../src/site-config.js';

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

addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  const config = runtimeSiteConfig(event.env);
  if (url.pathname.startsWith('/api/')) {
    const waitUntil = (p) => event.waitUntil(p);
    event.respondWith(
      api.handleApi(request, waitUntil, config, event.env).catch((err) => api.handleError(err, url.pathname)),
    );
    return;
  }
  event.respondWith(fetch(request).then((res) => injectSiteConfig(res, config, url.pathname)));
});
