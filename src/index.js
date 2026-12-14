import {
  DouyinError, resolveShare, getAweme, getComments, getReplies,
  resolveUser, getProfile, getUserPosts, getLiveRoom, fetchLiveMessages,
  resolveVideoCdn, seedHealth,
} from './lib/douyin.js';
import { decodeLiveResponse } from './lib/proto.js';
import {
  resolveKuaishou, getKuaishouPhoto, getKuaishouUser, getKuaishouLive,
} from './lib/kuaishou.js';
import { SEEDS } from './seeds.js';

const CACHE_HOST = 'https://cache.douyin-tool.local';
const SECURITY = {
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
  'permissions-policy': 'camera=(), microphone=(), geolocation=()',
};

const json = (data, status = 200, extra = {}) => new Response(JSON.stringify(data), {
  status,
  headers: {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    ...SECURITY,
    ...extra,
  },
});

const errorResponse = (err) => {
  if (!(err instanceof DouyinError)) {
    // Never echo raw upstream/exception text: it can include internal hosts or
    // request details. The stack is already logged by the caller.
    return json({ error: '服务异常，请稍后重试', code: 'INTERNAL' }, 500);
  }
  return json({ error: err.message || '请求失败', code: err.code || 'BAD_INPUT' }, err.status);
};

// Read the JSON body with a hard byte cap, including chunked requests that
// omit Content-Length. Cloudflare would otherwise buffer the whole body.
async function readLimitedText(request, limit) {
  if (!request.body) return '';
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limit) {
      await reader.cancel().catch(() => {});
      throw new DouyinError('内容过长，请只粘贴分享口令或链接', 'TOO_LARGE', 413);
    }
    chunks.push(value);
  }
  const buf = new Uint8Array(total);
  let off = 0;
  for (const chunk of chunks) { buf.set(chunk, off); off += chunk.byteLength; }
  return new TextDecoder().decode(buf);
}

async function cached(ctx, key, ttl, producer) {
  const cache = caches.default;
  const req = new Request(`${CACHE_HOST}/${encodeURIComponent(key)}`, { method: 'GET' });
  const hit = await cache.match(req);
  if (hit) return await hit.json();
  const data = await producer();
  const res = new Response(JSON.stringify(data), {
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': `public, max-age=${ttl}` },
  });
  ctx.waitUntil(cache.put(req, res.clone()));
  return data;
}

// Cheap in-isolate abuse guard. Cloudflare may run several isolates, so this
// is not a hard quota; it just blunts scripted bursts against a public worker.
const RATE = { windowMs: 60_000, max: 150 };
const rateBuckets = new Map();
function allowRequest(request) {
  const ip = request.headers.get('cf-connecting-ip') || 'local';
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
  '/api/health', '/api/aweme', '/api/comments', '/api/replies',
  '/api/user', '/api/user/posts', '/api/live', '/api/live/messages', '/api/video-url',
  '/api/ks/photo', '/api/ks/user', '/api/ks/live',
]);

const KUAISHOU_HINT = /kuaishou\.com|gifshow\.com|chenzhongtech\.com/i;

const intParam = (url, name, fallback = 0) => {
  const raw = url.searchParams.get(name);
  if (raw === null || raw === '') return fallback;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : fallback;
};

async function handleApi(request, env, ctx) {
  const url = new URL(request.url);
  const path = url.pathname;

  if (path !== '/api/health' && !allowRequest(request)) {
    return json({ error: '请求过于频繁，请稍后再试', code: 'RATE_LIMITED' }, 429, { 'retry-after': '60' });
  }
  if (READ_ROUTES.has(path) && request.method !== 'GET' && request.method !== 'HEAD') {
    return json({ error: 'Method Not Allowed' }, 405);
  }

  if (path === '/api/health') {
    return json({ ok: true, seeds: SEEDS.length, seed_health: seedHealth(), now: Date.now() });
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
    const parsed = KUAISHOU_HINT.test(body.text)
      ? await resolveKuaishou(body.text)
      : await resolveShare(body.text);
    return json(parsed);
  }

  if (path === '/api/aweme') {
    const id = (url.searchParams.get('id') || '').trim();
    if (!/^\d{8,}$/.test(id)) return json({ error: '作品 ID 不正确' }, 400);
    const fresh = url.searchParams.get('fresh') === '1';
    // v2 key: the v1 entries predate video_id / CDN-safe URLs.
    const data = fresh
      ? await getAweme(id)
      : await cached(ctx, `aweme:v2:${id}`, 600, () => getAweme(id));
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
    const fresh = url.searchParams.get('fresh') === '1';
    const data = fresh
      ? await getComments(id, cursor, count)
      : await cached(ctx, `comments:${id}:${cursor}:${count}`, 300, () => getComments(id, cursor, count));
    return json(data);
  }

  if (path === '/api/replies') {
    const id = (url.searchParams.get('id') || '').trim();
    const cid = (url.searchParams.get('comment_id') || '').trim();
    if (!/^\d{8,}$/.test(id) || !cid) return json({ error: '参数不正确' }, 400);
    const cursor = intParam(url, 'cursor', 0);
    const count = Math.min(30, Math.max(1, intParam(url, 'count', 10)));
    const data = await cached(ctx, `replies:${id}:${cid}:${cursor}:${count}`, 300, () => getReplies(id, cid, cursor, count));
    return json(data);
  }

  if (path === '/api/user') {
    const q = (url.searchParams.get('q') || '').trim();
    if (!q) return json({ error: '请输入抖音号或主页链接' }, 400);
    if (q.length > 300) return json({ error: '输入内容过长', code: 'BAD_INPUT' }, 400);
    const data = await cached(ctx, `user:${q}`, 600, async () => {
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
    const fresh = url.searchParams.get('fresh') === '1';
    const data = fresh
      ? await getUserPosts(sec, cursor, count)
      : await cached(ctx, `posts:${sec}:${cursor}:${count}`, 300, () => getUserPosts(sec, cursor, count));
    return json(data);
  }

  if (path === '/api/live') {
    const rid = (url.searchParams.get('rid') || '').replace(/\D/g, '');
    if (!/^\d{5,}$/.test(rid)) return json({ error: '直播间 ID 不正确' }, 400);
    const data = await cached(ctx, `live:${rid}`, 15, () => getLiveRoom(rid));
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
    const fresh = url.searchParams.get('fresh') === '1';
    const data = fresh
      ? await getKuaishouPhoto(id)
      : await cached(ctx, `ks:photo:${id}`, 600, () => getKuaishouPhoto(id));
    return json(data);
  }

  if (path === '/api/ks/user') {
    const q = (url.searchParams.get('q') || '').trim();
    if (!q) return json({ error: '请输入快手号或主页链接' }, 400);
    if (q.length > 2000) return json({ error: '输入内容过长', code: 'BAD_INPUT' }, 400);
    const data = await cached(ctx, `ks:user:${q}`, 300, () => getKuaishouUser(q));
    return json(data);
  }

  if (path === '/api/ks/live') {
    const id = (url.searchParams.get('id') || '').trim().slice(0, 2000);
    if (!id) return json({ error: '快手直播间 ID 不正确' }, 400);
    const data = await cached(ctx, `ks:live:${id}`, 15, () => getKuaishouLive(id));
    return json(data);
  }

  return json({ error: 'Not Found' }, 404);
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      try {
        return await handleApi(request, env, ctx);
      } catch (err) {
        // 4xx are expected user input problems; only log real failures.
        if (!(err instanceof DouyinError) || err.status >= 500) {
          console.error('api error', url.pathname, err?.stack || err);
        }
        return errorResponse(err);
      }
    }
    return env.ASSETS.fetch(request);
  },
};
