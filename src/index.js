// Cloudflare Workers entry. Everything platform-neutral lives in ./core/api.js;
// this file only binds Workers' cache, client IP, and static asset binding.
import { createApi } from './core/api.js';
import { runtimeSiteConfig, injectSiteConfig } from './site-config.js';

const CACHE_HOST = 'https://cache.douyin-tool.local';
const cacheRequest = (key) => new Request(`${CACHE_HOST}/${encodeURIComponent(key)}`, { method: 'GET' });

const cfCache = {
  async read(key) {
    const hit = await caches.default.match(cacheRequest(key));
    return hit ? hit.json() : null;
  },
  async write(key, data, ttl) {
    const res = new Response(JSON.stringify(data), {
      headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': `public, max-age=${ttl}` },
    });
    await caches.default.put(cacheRequest(key), res);
  },
  remove: (key) => caches.default.delete(cacheRequest(key)),
};

const api = createApi({
  cache: cfCache,
  clientIp: (request) => request.headers.get('cf-connecting-ip') || 'local',
});

export default {
  /** 5 分钟一次预热热榜，用户请求永远命中缓存。 */
  async scheduled(event, env, ctx) {
    ctx.waitUntil(api.warmHot(env).catch(() => null));
  },

  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const config = runtimeSiteConfig(env);
    if (url.pathname.startsWith('/api/')) {
      try {
        return await api.handleApi(request, ctx.waitUntil.bind(ctx), config, env);
      } catch (err) {
        return api.handleError(err, url.pathname);
      }
    }
    const res = await env.ASSETS.fetch(request);
    return injectSiteConfig(res, config, url.pathname);
  },
};
