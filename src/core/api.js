// Platform-neutral API pipeline. Every runtime supplies the parts this module
// cannot know: a JSON cache and the client IP. Static asset serving stays in the
// runtime entry because each platform does it differently (Workers binding,
// EdgeOne static routing, origin fetch).
//
// `handleApi(request, waitUntil)` is request-scoped on purpose: Workers can run
// several requests concurrently in one isolate, so a module-level "current ctx"
// would leak a background task into the wrong request.
import {
  DouyinError, resolveShare, getAweme, getComments, getReplies,
  resolveUser, getProfile, getUserPosts, getLiveRoom, fetchLiveMessages,
  resolveVideoCdn, seedHealth, getHotSearch, getHotTopicVideo,
} from '../lib/douyin.js';
import { decodeLiveResponse } from '../lib/proto.js';
import {
  resolveKuaishou, parseKuaishouUrl, getKuaishouPhoto, getKuaishouUser, getKuaishouLive,
  getKuaishouComments, getKuaishouReplies,
} from '../lib/kuaishou.js';
import { resolveBilibili, getBilibiliVideo } from '../lib/bilibili.js';
import { resolveXiaohongshu, getXiaohongshuNote } from '../lib/xiaohongshu.js';
import { resolveWeibo, getWeiboStatus } from '../lib/weibo.js';
import { resolveXigua, getXiguaVideo } from '../lib/toutiao.js';
import { resolvePipigx, getPipigxPost } from '../lib/pipigx.js';
import { resolvePipixia, getPipixiaItem } from '../lib/pipixia.js';
import { resolveZuiyou, getZuiyouPost } from '../lib/zuiyou.js';
import { resolveJimeng, getJimengItem } from '../lib/jimeng.js';
import { resolveDoubao, getDoubaoPost } from '../lib/doubao.js';
import { resolveNetease, getNeteaseSong } from '../lib/netease.js';
import { BROWSER_UA, MOBILE_UA, hostMatches } from '../lib/parse-utils.js';
import { SEEDS, HOT_AC } from '../seeds.js';
import { publicSiteConfig } from '../site-config.js';

const SECURITY = {
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
  'permissions-policy': 'camera=(), microphone=(), geolocation=()',
};

export const json = (data, status = 200, extra = {}) => new Response(JSON.stringify(data), {
  status,
  headers: {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    ...SECURITY,
    ...extra,
  },
});

export const errorResponse = (err) => {
  if (!(err instanceof DouyinError)) {
    // Never echo raw upstream/exception text: it can include internal hosts or
    // request details. The stack is already logged by the caller.
    return json({ error: '服务异常，请稍后重试', code: 'INTERNAL' }, 500);
  }
  return json({ error: err.message || '请求失败', code: err.code || 'BAD_INPUT' }, err.status);
};

// Read the body with a hard byte cap (16 KiB for /api/parse). request.text() is
// the primary path: EdgeOne Pages' request object may not expose a usable
// request.body stream at all, while request.text() returns the real payload.
// Content-Length is checked first to refuse oversized bodies before buffering;
// the post-read UTF-8 byte length check catches chunked bodies that omit it.
async function readLimitedText(request, limit) {
  const tooLarge = () => new DouyinError('内容过长，请只粘贴分享口令或链接', 'TOO_LARGE', 413);
  const declared = Number(request.headers?.get?.('content-length') || 0);
  if (declared > limit) throw tooLarge();

  const encoder = new TextEncoder();
  if (typeof request.text === 'function') {
    try {
      const text = await request.text();
      if (typeof text === 'string' && text.length > 0) {
        if (encoder.encode(text).byteLength > limit) throw tooLarge();
        return text;
      }
    } catch (err) {
      if (err instanceof DouyinError) throw err;
      // fall through to the stream path below
    }
  }

  const stream = request.body;
  if (!stream || typeof stream.getReader !== 'function') return '';
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  const parts = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (typeof value === 'string') {
        total += encoder.encode(value).byteLength;
        if (total > limit) {
          await reader.cancel().catch(() => {});
          throw tooLarge();
        }
        parts.push(value);
      } else {
        const chunk = ArrayBuffer.isView(value)
          ? new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
          : new Uint8Array(value);
        total += chunk.byteLength;
        if (total > limit) {
          await reader.cancel().catch(() => {});
          throw tooLarge();
        }
        parts.push(decoder.decode(chunk, { stream: true }));
      }
    }
    parts.push(decoder.decode());
    return parts.join('');
  } catch (err) {
    if (err instanceof DouyinError) throw err;
    try { reader.releaseLock(); } catch { /* ignore */ }
    return '';
  }
}

// Cache entries are addressed by URL, so a 700-character signed share link or a
// pasted profile URL would blow the key up. Long inputs keep a readable prefix
// and collapse into a stable 53-bit hash.
function hashKey(value) {
  let h = 0x811c9dc5;
  for (let i = 0; i < value.length; i++) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}
const keyOf = (value) => {
  const s = String(value);
  return s.length <= 280 ? s : `${s.slice(0, 120)}#${hashKey(s)}`;
};

/** Live pages are addressed by room id; the signed URL is only an input. */
const ksRoomKey = (input) => parseKuaishouUrl(String(input || ''))?.id || keyOf(input);

// Cheap in-isolate abuse guard. Runtimes may run several isolates, so this is
// not a hard quota; it just blunts scripted bursts against a public endpoint.
const RATE = { windowMs: 60_000, max: 150 };
const rateBuckets = new Map();
function allowRequest(ip) {
  const now = Date.now();
  const bucket = rateBuckets.get(ip);
  if (!bucket || now - bucket.start >= RATE.windowMs) {
    rateBuckets.set(ip, { start: now, count: 1 });
    return true;
  }
  bucket.count += 1;
  if (rateBuckets.size > 2000) {
    for (const [key, value] of rateBuckets) {
      if (now - value.start >= RATE.windowMs) rateBuckets.delete(key);
    }
  }
  return bucket.count <= RATE.max;
}

const READ_ROUTES = new Set([
  '/api/health', '/api/site-config', '/api/aweme', '/api/comments', '/api/replies',
  '/api/user', '/api/user/posts', '/api/live', '/api/live/messages', '/api/video-url',
  '/api/ks/photo', '/api/ks/user', '/api/ks/live', '/api/ks/comments', '/api/ks/replies',
  '/api/hot', '/api/hot/topic',
  '/api/bili/video', '/api/xhs/note', '/api/weibo/status', '/api/xigua/video',
  '/api/pipigx/post', '/api/pipixia/item', '/api/zuiyou/post',
  '/api/jimeng/item', '/api/doubao/post', '/api/netease/song',
  '/api/media/proxy',
]);

/* 热榜：5 分钟边缘缓存 + 一天内的 LKG 快照，上游抖动时降级不报错 */
const HOT_PLATFORMS = new Set(['douyin']);
const HOT_KEY = (platform) => `hot:${platform}:v1`;
const HOT_LAST = (platform) => `hot:${platform}:last`;
const HOT_TTL = 300;
const HOT_LAST_TTL = 86_400;
const HOT_FRESH_GAP = 60;

/** 把种子里的 ac 对拼成 Cookie 头；凭证缺失时返回空串，上游照常返回空壳。 */
const acCookie = (ac) => (ac?.nonce && ac?.signature ? `__ac_nonce=${ac.nonce}; __ac_signature=${ac.signature}` : '');

const KUAISHOU_HINT = /kuaishou\.com|gifshow\.com|chenzhongtech\.com/i;
const BILI_HINT = /bilibili\.com|b23\.tv|bili2233\.cn|bili\.im/i;
const XHS_HINT = /xiaohongshu\.com|xhslink\.com|xhs\.com/i;
const WEIBO_HINT = /weibo\.com|weibo\.cn|t\.cn\//i;
const XIGUA_HINT = /ixigua\.com|toutiao\.com|ixiguavideo\.com/i;
const PIPIGX_HINT = /pipigx\.com|ippzone\.com/i;
const PPIXIA_HINT = /pipix\.com/i;
const ZUIYOU_HINT = /izuiyou\.com|xiaochuankeji\.cn/i;
const JIMENG_HINT = /jimeng\.jianying\.com|aiseet\.atry\.com/i;
const DOUBAO_HINT = /doubao\.com/i;
const NETEASE_HINT = /music\.163\.com|163cn\.tv/i;

const MEDIA_PROXY_HOSTS = [
  'hdslb.com', 'bilibili.com', 'bilivideo.com', 'bilivideo.cn', 'akamaized.net',
  'weibocdn.com', 'weibo.com', 'sinaimg.cn',
  'xhscdn.com', 'xiaohongshu.com',
  'toutiao.com', 'ixigua.com', 'pstatp.com', 'toutiaoimg.com', 'toutiaocdn.com', 'toutiaocdn.net',
  'toutiaovod.com', 'bytecdn.cn', 'byteimg.com', 'douyinvod.com',
  'douyinstatic.com', 'douyinpic.com', 'douyincdn.com',
  'szsttkj.com', 'ippzone.com', 'pipigx.com',
  'izuiyou.com', 'xiaochuankeji.cn',
  'ppxvod.com', 'zjcdn.com',
  'vlabvod.com',
  'music.126.net', 'music.163.com',
  'doubaocdn.com', 'doubao.com',
];

function mediaReferer(hostname) {
  if (hostMatches(hostname, ['hdslb.com', 'bilibili.com', 'bilivideo.com', 'bilivideo.cn', 'akamaized.net'])) return 'https://www.bilibili.com/';
  if (hostMatches(hostname, ['sinaimg.cn', 'weibo.com', 'weibocdn.com'])) return 'https://weibo.com/';
  if (hostMatches(hostname, ['xhscdn.com', 'xiaohongshu.com'])) return 'https://www.xiaohongshu.com/';
  if (hostMatches(hostname, ['szsttkj.com', 'ippzone.com', 'pipigx.com'])) return 'https://h5.pipigx.com/';
  if (hostMatches(hostname, ['izuiyou.com', 'xiaochuankeji.cn'])) return 'https://www.izuiyou.com/';
  if (hostMatches(hostname, ['ppxvod.com'])) return 'https://h5.pipix.com/';
  if (hostMatches(hostname, ['vlabvod.com'])) return 'https://jimeng.jianying.com/';
  if (hostMatches(hostname, ['music.126.net', 'music.163.com'])) return 'https://music.163.com/';
  if (hostMatches(hostname, ['doubaocdn.com', 'doubao.com'])) return 'https://www.doubao.com/';
  if (hostMatches(hostname, ['douyinvod.com', 'douyinstatic.com', 'douyinpic.com', 'douyincdn.com', 'zjcdn.com'])) return 'https://www.douyin.com/';
  return 'https://www.ixigua.com/';
}

// Alternate CDN hosts serving identical paths, tried in order when a node times out.
function cdnFallbackUrls(u) {
  if (hostMatches(u.hostname, ['douyinstatic.com']) && /^sf\d+-cdn-tos\./.test(u.hostname)) {
    const hosts = [u.hostname, 'sf3-cdn-tos.douyinstatic.com', 'sf6-cdn-tos.douyinstatic.com'];
    return [...new Set(hosts)].map((h) => {
      const copy = new URL(u.toString());
      copy.hostname = h;
      return copy.toString();
    });
  }
  if (!hostMatches(u.hostname, ['szsttkj.com'])) return [u.toString()];
  const hosts = [u.hostname, 'xlal-ppvideo.szsttkj.com', 'video03.szsttkj.com', 'video01.szsttkj.com'];
  const unique = [...new Set(hosts)];
  return unique.map((h) => {
    const copy = new URL(u.toString());
    copy.hostname = h;
    return copy.toString();
  });
}

async function proxyMedia(request) {
  let current = (new URL(request.url)).searchParams.get('url') || '';
  for (let hop = 0; hop < 8; hop++) {
    let u;
    try { u = new URL(current); } catch { return json({ error: '媒体地址不正确', code: 'BAD_INPUT' }, 400); }
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return json({ error: '媒体协议不支持', code: 'BAD_INPUT' }, 400);
    if (!hostMatches(u.hostname, MEDIA_PROXY_HOSTS)) return json({ error: '不支持代理该域名', code: 'BAD_INPUT' }, 400);

    const isZuiyouCdn = hostMatches(u.hostname, ['izuiyou.com', 'xiaochuankeji.cn']);
    const candidates = cdnFallbackUrls(u);
    // Bound only time-to-headers. A persistent AbortSignal.timeout would also abort the
    // response body mid-download once the timer fires.
    const headerTimeoutMs = hostMatches(u.hostname, ['szsttkj.com', 'douyinstatic.com']) ? 8000 : (isZuiyouCdn ? 25000 : 15000);
    const range = request.headers.get('range');
    const ifRange = request.headers.get('if-range');

    let upstream = null;
    for (const candidate of candidates) {
      const cu = new URL(candidate);
      const headers = {
        'user-agent': isZuiyouCdn ? MOBILE_UA : BROWSER_UA,
        Referer: mediaReferer(cu.hostname),
      };
      if (range) headers.Range = range;
      if (ifRange) headers['If-Range'] = ifRange;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), headerTimeoutMs);
      try {
        const res = await fetch(candidate, {
          method: request.method === 'HEAD' ? 'HEAD' : 'GET',
          redirect: 'manual',
          headers,
          signal: controller.signal,
        });
        clearTimeout(timer);
        if (res.status === 502 || res.status === 503 || res.status === 504) {
          await res.body?.cancel().catch(() => {});
          upstream = res;
          continue;
        }
        upstream = res;
        break;
      } catch {
        clearTimeout(timer);
        upstream = null;
      }
    }
    if (!upstream) return json({ error: '媒体源连接超时', code: 'UPSTREAM_TIMEOUT' }, 504);

    if (upstream.status >= 300 && upstream.status < 400) {
      const loc = upstream.headers.get('location');
      await upstream.body?.cancel().catch(() => {});
      if (!loc) return json({ error: '媒体跳转缺少目标地址', code: 'UPSTREAM' }, 502);
      try { current = new URL(loc, u.toString()).toString(); } catch { return json({ error: '媒体跳转地址无效', code: 'UPSTREAM' }, 502); }
      continue;
    }

    const out = {
      'content-type': upstream.headers.get('content-type') || 'application/octet-stream',
      'cache-control': 'public, max-age=3600',
      'access-control-allow-origin': '*',
      ...SECURITY,
    };
    for (const h of ['content-length', 'content-range', 'accept-ranges', 'content-disposition']) {
      const v = upstream.headers.get(h);
      if (v) out[h] = v;
    }
    return new Response(request.method === 'HEAD' ? null : upstream.body, { status: upstream.status, headers: out });
  }
  return json({ error: '媒体跳转次数过多', code: 'UPSTREAM' }, 502);
}

const intParam = (url, name, fallback = 0) => {
  const raw = url.searchParams.get(name);
  if (raw === null || raw === '') return fallback;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : fallback;
};

/**
 * Bind one runtime's adapters into the route table.
 *
 * @param {object} adapters
 * @param {{ read(key: string): Promise<any|null>,
 *           write(key: string, data: any, ttl: number): Promise<any>,
 *           remove(key: string): Promise<any> }} adapters.cache
 * @param {(request: Request) => string} adapters.clientIp
 */
export function createApi({ cache, clientIp }) {
  async function handleApi(request, waitUntil, config, env = {}) {
    const background = (task) => {
      const p = Promise.resolve(task).catch(() => null);
      if (!waitUntil) return;
      try { waitUntil(p); } catch { /* runtime refused to extend the request */ }
    };

    /** Cached read; a cache failure degrades to a plain fetch. */
    async function cached(key, ttl, producer) {
      let hit = null;
      try { hit = await cache.read(key); } catch { hit = null; }
      if (hit !== null && hit !== undefined) return hit;
      const data = await producer();
      background(cache.write(key, data, ttl));
      return data;
    }

    /** Cached read with an optional bypass, shared by every platform route. */
    const readThrough = (key, ttl, producer, fresh = false) => (fresh
      ? producer()
      : cached(keyOf(key), ttl, producer));

    /** Read a cached JSON payload without producing one. */
    const cachePeek = async (key) => {
      try { return await cache.read(key); } catch { return null; }
    };

    /** Warm the edge cache in the background (prefetch / warm-up paths). */
    const cacheWarm = (key, ttl, producer) => background(cached(key, ttl, producer));

    /** 抓一次热榜并顺手留一份一天有效的 LKG 快照，供上游抖动时降级。 */
    async function produceHot(platform) {
      const payload = await getHotSearch();
      background(cached(HOT_LAST(platform), HOT_LAST_TTL, async () => payload));
      return payload;
    }

    /** 取热榜：命中缓存直接返回；上游失败就回退到最近一次成功的快照。 */
    async function loadHot(platform, fresh) {
      try {
        if (!fresh) {
          return { ...(await cached(HOT_KEY(platform), HOT_TTL, () => produceHot(platform))), stale: false };
        }
        // 手动刷新：拿最新的同时把缓存一起刷新，别让下一次请求又读到旧榜。
        const payload = await produceHot(platform);
        background(cached(HOT_KEY(platform), HOT_TTL, async () => payload));
        return { ...payload, stale: false };
      } catch (err) {
        const last = await cachePeek(HOT_LAST(platform));
        if (last) return { ...last, stale: true };
        throw err;
      }
    }

    /** fresh=1 手动刷新，按 IP 限到 60 秒一次；标记写进缓存而非内存。 */
    async function allowHotRefresh(ip) {
      const key = `hot:fresh:${ip}`;
      if ((await cachePeek(key)) !== null) return false;
      background(cache.write(key, '1', HOT_FRESH_GAP));
      return true;
    }

    /** Resolve a parse result into its full payload; mirrors the per-type routes. */
    async function loadParsed(parsed) {
      if (!parsed) return null;
      if (parsed.platform === 'kuaishou') {
        if (parsed.type === 'video') return cached(`ks:photo:${parsed.id}`, 600, () => getKuaishouPhoto(parsed.id));
        if (parsed.type === 'live') return cached(`ks:live:${ksRoomKey(parsed.url)}`, 15, () => getKuaishouLive(parsed.url));
        if (parsed.type === 'user') {
          // Same key as /api/ks/user so a paste and a direct query share one entry.
          const data = await cached(keyOf(`ks:user:${parsed.url}`), 300, () => getKuaishouUser(parsed.url));
          return { ...data, resolved: { url: parsed.url } };
        }
        return null;
      }
      if (parsed.platform === 'bilibili') {
        return cached(keyOf(`bili:video:${parsed.id}:${parsed.page || 1}`), 600, () => getBilibiliVideo(parsed.url || parsed.id, parsed.page || 1));
      }
      if (parsed.platform === 'xiaohongshu') {
        return cached(keyOf(`xhs:note:${parsed.url || parsed.id}`), 600, () => getXiaohongshuNote(parsed.url || parsed.id));
      }
      if (parsed.platform === 'weibo') {
        return cached(keyOf(`weibo:item:${parsed.id}`), 600, () => getWeiboStatus(parsed.url || parsed.id));
      }
      if (parsed.platform === 'xigua') {
        return cached(`xigua:video:${parsed.id}`, 600, () => getXiguaVideo(parsed.id));
      }
      if (parsed.platform === 'pipigx') {
        return cached(`pipigx:post:${parsed.id}:${parsed.mid || ''}`, 600, () => getPipigxPost(parsed.id, parsed.mid));
      }
      if (parsed.platform === 'pipixia') {
        return cached(`pipixia:item:${parsed.id}`, 600, () => getPipixiaItem(parsed.id));
      }
      if (parsed.platform === 'zuiyou') {
        return cached(`zuiyou:post:${parsed.id}`, 300, () => getZuiyouPost(parsed.id));
      }
      if (parsed.platform === 'jimeng') {
        return cached(`jimeng:item:${parsed.id}`, 600, () => getJimengItem(parsed.url || parsed.id));
      }
      if (parsed.platform === 'doubao') {
        return cached(keyOf(`doubao:post:${parsed.id}`), 300, () => getDoubaoPost(parsed.url || parsed.id, { cookie: env?.DOUBAO_COOKIE || '' }));
      }
      if (parsed.platform === 'netease') {
        return cached(`netease:song:${parsed.id}`, 600, () => getNeteaseSong(parsed.id));
      }
      if (parsed.type === 'video' && parsed.id) {
        return cached(`aweme:v6:${parsed.id}`, 600, () => getAweme(parsed.id));
      }
      return null;
    }

    const url = new URL(request.url);
    const path = url.pathname;

    if (path !== '/api/health' && !allowRequest(clientIp(request) || 'local')) {
      return json({ error: '请求过于频繁，请稍后再试', code: 'RATE_LIMITED' }, 429, { 'retry-after': '60' });
    }
    if (READ_ROUTES.has(path) && request.method !== 'GET' && request.method !== 'HEAD') {
      return json({ error: 'Method Not Allowed' }, 405);
    }

    if (path === '/api/health') {
      return json({ ok: true, seeds: SEEDS.length, seed_health: seedHealth(), now: Date.now() });
    }

    if (path === '/api/site-config') {
      return json(publicSiteConfig(config));
    }

    if (path === '/api/parse') {
      if (request.method !== 'POST') return json({ error: 'Method Not Allowed' }, 405);
      const declared = Number(request.headers.get('content-length') || 0);
      if (declared > 16 * 1024) return json({ error: '内容过长', code: 'TOO_LARGE' }, 413);
      let body;
      try { body = JSON.parse(await readLimitedText(request, 16 * 1024) || '{}'); } catch (err) {
        if (err instanceof DouyinError) return errorResponse(err);
        return json({ error: '请求格式错误' }, 400);
      }
      if (typeof body?.text !== 'string') return json({ error: '请求格式错误', code: 'BAD_INPUT' }, 400);
      const text = body.text;
      let resolver = resolveShare;
      let prefix = '';
      if (KUAISHOU_HINT.test(text)) { resolver = resolveKuaishou; prefix = 'ks:short:'; }
      else if (BILI_HINT.test(text)) { resolver = resolveBilibili; prefix = 'bili:short:'; }
      else if (XHS_HINT.test(text)) { resolver = resolveXiaohongshu; prefix = 'xhs:short:'; }
      else if (WEIBO_HINT.test(text)) { resolver = resolveWeibo; prefix = 'weibo:short:'; }
      else if (XIGUA_HINT.test(text)) { resolver = resolveXigua; prefix = 'xigua:short:'; }
      else if (PIPIGX_HINT.test(text)) { resolver = resolvePipigx; prefix = 'pipigx:short:'; }
      else if (PPIXIA_HINT.test(text)) { resolver = resolvePipixia; prefix = 'pipixia:short:'; }
      else if (ZUIYOU_HINT.test(text)) { resolver = resolveZuiyou; prefix = 'zuiyou:short:'; }
      else if (JIMENG_HINT.test(text)) { resolver = resolveJimeng; prefix = 'jm:short:'; }
      else if (DOUBAO_HINT.test(text)) { resolver = resolveDoubao; prefix = 'db:short:'; }
      else if (NETEASE_HINT.test(text)) { resolver = resolveNetease; prefix = 'wy:short:'; }
      const shortKey = prefix ? `${prefix}${text.trim().slice(0, 180)}` : '';
      let parsed = shortKey ? await cachePeek(shortKey) : null;
      if (!parsed) {
        parsed = await resolver(text);
        if (shortKey && parsed?.type === 'video') {
          background(cached(shortKey, 1800, async () => parsed));
        }
      }

      // `full=1` folds the follow-up fetch into the same round trip, which is the
      // hot path for both platforms (one request instead of parse → detail).
      if (url.searchParams.get('full') === '1') {
        const data = await loadParsed(parsed);
        // Warm the comment cache while the browser paints, so expanding the
        // comment section feels instant instead of starting a cold fetch.
        if (parsed.platform === 'kuaishou' && parsed.type === 'video' && data) {
          background(cached(`ks:cmt:v3:${parsed.id}:`, 300, () => getKuaishouComments(parsed.id, '')));
        }
        return json({ ...parsed, type: data?.type || parsed.type, data });
      }
      return json(parsed);
    }

    if (path === '/api/aweme') {
      const id = (url.searchParams.get('id') || '').trim();
      if (!/^\d{8,}$/.test(id)) return json({ error: '作品 ID 不正确' }, 400);
      const data = await readThrough(`aweme:v6:${id}`, 600, () => getAweme(id), url.searchParams.get('fresh') === '1');
      return json(data);
    }

    if (path === '/api/video-url') {
      const vid = (url.searchParams.get('vid') || '').trim();
      const ratio = (url.searchParams.get('ratio') || '1080p').trim().toLowerCase();
      const data = await resolveVideoCdn(vid, ratio);
      return json(data);
    }

    if (path === '/api/comments') {
      const id = (url.searchParams.get('id') || '').trim();
      if (!/^\d{8,}$/.test(id)) return json({ error: '作品 ID 不正确' }, 400);
      const cursor = intParam(url, 'cursor', 0);
      const count = Math.min(50, Math.max(1, intParam(url, 'count', 20)));
      const data = await readThrough(`comments:${id}:${cursor}:${count}`, 300, () => getComments(id, cursor, count));
      return json(data);
    }

    if (path === '/api/replies') {
      const id = (url.searchParams.get('id') || '').trim();
      const cid = (url.searchParams.get('comment_id') || '').trim();
      if (!/^\d{8,}$/.test(id) || !cid) return json({ error: '参数不正确' }, 400);
      const cursor = intParam(url, 'cursor', 0);
      const count = Math.min(30, Math.max(1, intParam(url, 'count', 10)));
      const data = await cached(`replies:${id}:${cid}:${cursor}:${count}`, 300, () => getReplies(id, cid, cursor, count));
      return json(data);
    }

    if (path === '/api/user') {
      const q = (url.searchParams.get('q') || '').trim();
      if (!q) return json({ error: '请输入抖音号或主页链接' }, 400);
      if (q.length > 300) return json({ error: '输入内容过长', code: 'BAD_INPUT' }, 400);
      const data = await cached(keyOf(`user:${q}`), 600, async () => {
        const resolved = await resolveUser(q);
        const user = await getProfile(resolved.sec_uid);
        return { user, resolved: { source: resolved.source } };
      });
      return json(data);
    }

    if (path === '/api/user/posts') {
      const sec = (url.searchParams.get('sec_uid') || '').trim();
      if (!/^MS4wLjABAAAA[A-Za-z0-9_-]+$/.test(sec)) return json({ error: '用户参数不正确' }, 400);
      const cursor = intParam(url, 'cursor', 0);
      const count = Math.min(30, Math.max(1, intParam(url, 'count', 18)));
      const data = await readThrough(`posts:${sec}:${cursor}:${count}`, 300, () => getUserPosts(sec, cursor, count));
      return json(data);
    }

    if (path === '/api/live') {
      const rid = (url.searchParams.get('rid') || '').replace(/\D/g, '');
      if (!/^\d{5,}$/.test(rid)) return json({ error: '直播间 ID 不正确' }, 400);
      // Live payloads are the most time-sensitive thing here; 15s is a compromise
      // between freshness and not hammering the upstream on every page view.
      const data = await cached(`live:${rid}`, 15, () => getLiveRoom(rid));
      return json(data);
    }

    if (path === '/api/live/messages') {
      const roomId = (url.searchParams.get('room_id') || '').trim();
      const rid = (url.searchParams.get('rid') || '').replace(/\D/g, '');
      if (!/^\d{8,}$/.test(roomId) || !/^\d{5,}$/.test(rid)) {
        return json({ error: '直播间参数不正确' }, 400);
      }
      const cursor = (url.searchParams.get('cursor') || '').slice(0, 2048);
      const ext = (url.searchParams.get('internal_ext') || '').slice(0, 4096);
      const buf = await fetchLiveMessages({ room_id: roomId, web_rid: rid }, cursor, ext);
      const decoded = decodeLiveResponse(buf);
      return json({ ...decoded, ts: Date.now() });
    }

    if (path === '/api/ks/photo') {
      const id = (url.searchParams.get('id') || '').trim();
      if (!/^[A-Za-z0-9_.-]{6,}$/.test(id)) return json({ error: '快手作品 ID 不正确' }, 400);
      const data = await readThrough(`ks:photo:${id}`, 600, () => getKuaishouPhoto(id), url.searchParams.get('fresh') === '1');
      return json(data);
    }

    if (path === '/api/ks/user') {
      const q = (url.searchParams.get('q') || '').trim();
      if (!q) return json({ error: '请输入快手号或主页链接' }, 400);
      if (q.length > 2000) return json({ error: '输入内容过长', code: 'BAD_INPUT' }, 400);
      const data = await cached(keyOf(`ks:user:${q}`), 300, () => getKuaishouUser(q));
      // Opening a work from the grid is the next thing this visitor does; warm
      // the first few so the click does not wait on an upstream round trip.
      for (const post of (data.posts || []).filter((p) => p.type === 'video').slice(0, 3)) {
        cacheWarm(`ks:photo:${post.id}`, 600, () => getKuaishouPhoto(post.id));
      }
      return json(data);
    }

    if (path === '/api/ks/comments') {
      const id = (url.searchParams.get('id') || '').trim();
      if (!/^[A-Za-z0-9_.-]{6,}$/.test(id)) return json({ error: '快手作品 ID 不正确' }, 400);
      const pcursor = (url.searchParams.get('cursor') || '').slice(0, 64);
      const data = await cached(`ks:cmt:v3:${id}:${pcursor}`, 300, () => getKuaishouComments(id, pcursor));
      return json(data);
    }

    if (path === '/api/ks/replies') {
      const id = (url.searchParams.get('id') || '').trim();
      const cid = (url.searchParams.get('comment_id') || '').trim();
      if (!/^[A-Za-z0-9_.-]{6,}$/.test(id) || !cid) return json({ error: '评论参数不正确' }, 400);
      const pcursor = (url.searchParams.get('cursor') || '').slice(0, 64);
      const data = await cached(`ks:rep:v3:${id}:${cid}:${pcursor}`, 300, () => getKuaishouReplies(id, cid, pcursor));
      return json(data);
    }

    if (path === '/api/ks/live') {
      const id = (url.searchParams.get('id') || '').trim().slice(0, 2000);
      if (!id) return json({ error: '快手直播间 ID 不正确' }, 400);
      // A live share URL carries ~700 characters of signature; key off the room
      // id instead so refreshes and re-pastes land on the same cache entry.
      const data = await readThrough(`ks:live:${ksRoomKey(id)}`, 15, () => getKuaishouLive(id), url.searchParams.get('fresh') === '1');
      return json(data);
    }

    if (path === '/api/bili/video') {
      const q = (url.searchParams.get('q') || url.searchParams.get('id') || '').trim();
      const page = Math.max(1, intParam(url, 'p', 1) || 1);
      if (!q || q.length > 300) return json({ error: 'B 站作品参数不正确', code: 'BAD_INPUT' }, 400);
      const data = await readThrough(`bili:video:${q}:${page}`, 600, () => getBilibiliVideo(q, page));
      return json(data);
    }

    if (path === '/api/xhs/note') {
      const q = (url.searchParams.get('q') || url.searchParams.get('id') || '').trim();
      if (!q || q.length > 2000) return json({ error: '小红书笔记参数不正确', code: 'BAD_INPUT' }, 400);
      const data = await readThrough(`xhs:note:${q}`, 600, () => getXiaohongshuNote(q));
      return json(data);
    }

    if (path === '/api/weibo/status') {
      const q = (url.searchParams.get('q') || url.searchParams.get('id') || '').trim();
      if (!q || q.length > 2000) return json({ error: '微博作品参数不正确', code: 'BAD_INPUT' }, 400);
      const data = await readThrough(`weibo:item:${q}`, 600, () => getWeiboStatus(q));
      return json(data);
    }

    if (path === '/api/xigua/video') {
      const q = (url.searchParams.get('q') || url.searchParams.get('id') || '').trim();
      if (!q || q.length > 2000) return json({ error: '西瓜/头条作品参数不正确', code: 'BAD_INPUT' }, 400);
      const data = await readThrough(`xigua:video:${q}`, 600, () => getXiguaVideo(q));
      return json(data);
    }

    if (path === '/api/pipigx/post') {
      const q = (url.searchParams.get('q') || url.searchParams.get('id') || '').trim();
      if (!q || q.length > 2000) return json({ error: '皮皮搞笑作品参数不正确', code: 'BAD_INPUT' }, 400);
      const data = await readThrough(keyOf(`pipigx:q:${q}`), 600, () => getPipigxPost(q));
      return json(data);
    }

    if (path === '/api/pipixia/item') {
      const q = (url.searchParams.get('q') || url.searchParams.get('id') || '').trim();
      if (!q || q.length > 2000) return json({ error: '皮皮虾作品参数不正确', code: 'BAD_INPUT' }, 400);
      const data = await readThrough(keyOf(`pipixia:q:${q}`), 600, () => getPipixiaItem(q));
      return json(data);
    }

    if (path === '/api/zuiyou/post') {
      const q = (url.searchParams.get('q') || url.searchParams.get('id') || '').trim();
      if (!q || q.length > 2000) return json({ error: '最右作品参数不正确', code: 'BAD_INPUT' }, 400);
      const data = await readThrough(keyOf(`zuiyou:q:${q}`), 300, () => getZuiyouPost(q));
      return json(data);
    }

    if (path === '/api/jimeng/item') {
      const q = (url.searchParams.get('q') || url.searchParams.get('id') || '').trim();
      if (!q || q.length > 2000) return json({ error: '即梦作品参数不正确', code: 'BAD_INPUT' }, 400);
      const data = await readThrough(keyOf(`jm:q:${q}`), 600, () => getJimengItem(q));
      return json(data);
    }

    if (path === '/api/doubao/post') {
      const q = (url.searchParams.get('q') || url.searchParams.get('id') || '').trim();
      if (!q || q.length > 2000) return json({ error: '豆包分享参数不正确', code: 'BAD_INPUT' }, 400);
      const data = await readThrough(keyOf(`db:q:${q}`), 300, () => getDoubaoPost(q, { cookie: env?.DOUBAO_COOKIE || '' }));
      return json(data);
    }

    if (path === '/api/netease/song') {
      const q = (url.searchParams.get('q') || url.searchParams.get('id') || '').trim();
      if (!q || q.length > 2000) return json({ error: '网易云歌曲参数不正确', code: 'BAD_INPUT' }, 400);
      const data = await readThrough(keyOf(`wy:q:${q}`), 600, () => getNeteaseSong(q));
      return json(data);
    }

    if (path === '/api/media/proxy') {
      return proxyMedia(request);
    }

    if (path === '/api/hot') {
      const platform = (url.searchParams.get('platform') || 'douyin').toLowerCase();
      if (!HOT_PLATFORMS.has(platform)) {
        return json({ error: '这个平台的热榜还在接入', code: 'PLATFORM_NOT_READY' }, 400);
      }
      const wantsFresh = url.searchParams.get('fresh') === '1';
      if (wantsFresh && !(await allowHotRefresh(clientIp(request) || 'local'))) {
        return json({ error: '刚刷新过，60 秒后再试', code: 'FRESH_RATE_LIMITED' }, 429, { 'retry-after': '60' });
      }
      const data = await loadHot(platform, wantsFresh);
      return json(data, 200, {
        'cache-control': 'public, max-age=120, s-maxage=300',
        'x-hot-stale': data.stale ? '1' : '0',
      });
    }

    if (path === '/api/hot/topic') {
      const sid = (url.searchParams.get('sentence_id') || '').trim();
      if (!/^\d{6,20}$/.test(sid)) return json({ error: '热点参数不正确' }, 400);
      // 热点一天内几乎不变，映射缓存半小时；换榜后最坏多等一次上游。
      const mapping = await readThrough(`hot:topic:${sid}`, 1800, () => getHotTopicVideo(sid, {
        cookie: config?.HOT_AC_COOKIE || acCookie(HOT_AC),
      }));
      // 顺手把作品详情一起带上：前端点进去就不用再打一次 /api/aweme。
      const data = await readThrough(`aweme:v6:${mapping.aweme_id}`, 600, () => getAweme(mapping.aweme_id))
        .catch(() => null);
      return json({ ...mapping, data }, 200, { 'cache-control': 'public, max-age=300, s-maxage=1800' });
    }

    return json({ error: 'Not Found' }, 404);
  }

  /** 4xx are expected user input problems; only log real failures. */
  function handleError(err, pathname) {
    if (!(err instanceof DouyinError) || err.status >= 500) {
      console.error('api error', pathname, err?.stack || err);
    }
    return errorResponse(err);
  }

  /**
   * Cron prewarm: refresh the hot list cache and the top topics' representative
   * videos. Uses the same cache keys as the request path so users land on warm
   * entries. Safe to call from any runtime's scheduled handler.
   */
  async function warmHot(env = {}) {
    const background = (task) => Promise.resolve(task).catch(() => null);
    const cached = async (key, ttl, producer) => {
      let hit = null;
      try { hit = await cache.read(key); } catch { hit = null; }
      if (hit !== null && hit !== undefined) return hit;
      const data = await producer();
      background(cache.write(key, data, ttl));
      return data;
    };
    const readThrough = (key, ttl, producer) => cached(keyOf(key), ttl, producer);
    const cookie = env.HOT_AC_COOKIE || acCookie(HOT_AC);
    const hot = await cached(HOT_KEY('douyin'), HOT_TTL, async () => {
      const payload = await getHotSearch();
      background(cached(HOT_LAST('douyin'), HOT_LAST_TTL, async () => payload));
      return payload;
    });
    for (const item of (hot?.items || []).slice(0, 3)) {
      const sid = String(item?.meta?.id || '');
      if (!/^\d{6,20}$/.test(sid)) continue;
      background(readThrough(`hot:topic:${sid}`, 1800, () => getHotTopicVideo(sid, { cookie })));
    }
    return hot;
  }

  return { handleApi, handleError, warmHot };
}
