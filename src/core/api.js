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
  async function handleApi(request, waitUntil, config) {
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
      if (parsed.type === 'video' && parsed.id) {
        return cached(`aweme:v4:${parsed.id}`, 600, () => getAweme(parsed.id));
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
      // Kuaishou links are handled by the SSR reader; anything else goes to the
      // Douyin resolver, which rejects foreign hosts on its own.
      const isKs = KUAISHOU_HINT.test(body.text);
      // Share codes cost a 302 hop to resolve. A resolved *video* URL is stable
      // (no signed query), so a repeat paste of the same code can skip that hop.
      const shortKey = isKs ? `ks:short:${body.text.trim().slice(0, 180)}` : '';
      let parsed = shortKey ? await cachePeek(shortKey) : null;
      if (!parsed) {
        parsed = isKs ? await resolveKuaishou(body.text) : await resolveShare(body.text);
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
        return json({ ...parsed, data });
      }
      return json(parsed);
    }

    if (path === '/api/aweme') {
      const id = (url.searchParams.get('id') || '').trim();
      if (!/^\d{8,}$/.test(id)) return json({ error: '作品 ID 不正确' }, 400);
      // v4 key: entries carry per-image video_h264_urls (non-HEVC bitrate ladder) for GIF fallback.
      const data = await readThrough(`aweme:v4:${id}`, 600, () => getAweme(id), url.searchParams.get('fresh') === '1');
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
      const data = await readThrough(`aweme:v4:${mapping.aweme_id}`, 600, () => getAweme(mapping.aweme_id))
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
