import { DouyinError, timeoutSignal } from './douyin.js';
import {
  BROWSER_UA, num, toHttps, extractHttpUrls, hostMatches, followRedirects, emptyMusic,
} from './parse-utils.js';

const PIPIGX_HOSTS = ['pipigx.com', 'ippzone.com'];

export const isPipigxHost = (host) => hostMatches(host, PIPIGX_HOSTS);

export function extractPipigxUrl(text) {
  return extractHttpUrls(text).find((u) => {
    try { return isPipigxHost(new URL(u).hostname); } catch { return false; }
  }) || '';
}

function extractPipigxParams(u) {
  const url = typeof u === 'string' ? new URL(u) : u;
  const pm = url.pathname.match(/\/(?:pp\/)?post\/(\d{6,20})/);
  const pid = url.searchParams.get('pid') || (pm ? pm[1] : '');
  if (!/^\d{6,20}$/.test(pid)) return null;
  return { pid, mid: (url.searchParams.get('mid') || '').replace(/\D/g, '') };
}

export function parsePipigxUrl(raw) {
  try {
    const u = new URL(String(raw || ''));
    if (!isPipigxHost(u.hostname)) return null;
    const p = extractPipigxParams(u);
    if (!p) return null;
    return { platform: 'pipigx', type: 'video', id: p.pid, mid: p.mid, url: u.toString() };
  } catch { return null; }
}

export async function resolvePipigx(text) {
  const input = String(text || '').trim();
  if (!input) throw new DouyinError('请粘贴皮皮搞笑分享口令或链接', 'BAD_INPUT', 400);
  if (input.length > 2000) throw new DouyinError('内容过长，请只粘贴分享口令或链接', 'BAD_INPUT', 400);

  if (/^\d{6,20}$/.test(input)) {
    return { platform: 'pipigx', type: 'video', id: input, mid: '', url: `https://h5.pipigx.com/pp/post/${input}` };
  }

  const url = extractPipigxUrl(input);
  if (!url) throw new DouyinError('没有找到皮皮搞笑链接，请检查是否复制完整', 'BAD_INPUT', 400);

  const direct = parsePipigxUrl(url);
  if (direct) return direct;

  const finalUrl = await followRedirects(url, {
    domains: PIPIGX_HOSTS,
    headers: { Referer: 'https://h5.pipigx.com/' },
    maxHops: 6,
  });
  const resolved = parsePipigxUrl(finalUrl);
  if (resolved) return resolved;
  throw new DouyinError('未能从链接中提取皮皮搞笑作品 ID，请复制完整帖子链接重试', 'UNSUPPORTED_URL', 400);
}

async function fetchContent(pid, mid) {
  try {
    const res = await fetch('https://h5.pipigx.com/ppapi/share/fetch_content', {
      method: 'POST',
      headers: {
        'user-agent': BROWSER_UA,
        'content-type': 'application/json',
        'accept-language': 'zh-CN,zh;q=0.9',
        Referer: 'https://h5.pipigx.com/',
        Origin: 'https://h5.pipigx.com',
      },
      body: JSON.stringify({ pid: Number(pid), mid: mid ? Number(mid) : null, type: 'post' }),
      signal: timeoutSignal(10000),
    });
    if (!res.ok) { await res.body?.cancel().catch(() => {}); return null; }
    return await res.json();
  } catch {
    return null;
  }
}

function pickImgUrl(entry) {
  const urls = entry && typeof entry.urls === 'object' && !Array.isArray(entry.urls) ? entry.urls : {};
  for (const key of ['origin', '540', '540_webp', '360', '360_webp']) {
    const arr = urls[key]?.urls;
    if (Array.isArray(arr) && arr[0]) return { url: toHttps(arr[0]), width: num(urls[key].w), height: num(urls[key].h) };
  }
  return { url: '', width: 0, height: 0 };
}

export function buildPipigxQualities(v) {
  const out = [];
  const seen = new Set();
  const push = (raw, res) => {
    const url = toHttps(raw);
    if (!url || seen.has(url)) return;
    seen.add(url);
    const r = num(res) || 540;
    out.push({
      quality: `${r}p`, label: `${r}P`, url, video_id: '', resolution: r, codec: 'H.264', bitrate: 0, watermark: false,
    });
  };
  const list = Array.isArray(v?.qualities) ? v.qualities : [];
  for (const q of list) {
    const arr = (Array.isArray(q?.urls) ? q.urls : [])
      .map((x) => (typeof x === 'string' ? x : x?.url))
      .filter(Boolean)
      // xlal-ppvideo is backed by Aliyun CDN and reaches overseas users far more reliably
      // than video01/video03; the media proxy falls back to the others if this host fails.
      .sort((a, b) => Number(b.includes('xlal-ppvideo.')) - Number(a.includes('xlal-ppvideo.')));
    push(arr[0], q?.resolution);
  }
  push(v?.urlsrc || v?.url, 540);
  out.sort((a, b) => b.resolution - a.resolution);
  return out;
}

function normalizePost(post, user) {
  const u = user && typeof user === 'object' ? user : {};
  const videos = post?.videos && typeof post.videos === 'object' ? Object.values(post.videos) : [];
  const v = videos.find((item) => item && (item.urlsrc || item.url)) || null;
  const rawImgs = Array.isArray(post?.imgs) ? post.imgs : [];
  const images = rawImgs.map(pickImgUrl).filter((x) => x.url).map((x) => ({
    url: x.url, download_url: x.url, width: x.width, height: x.height,
  }));

  const avatarArr = u?.avatar_urls?.origin?.urls;
  const base = {
    platform: 'pipigx',
    id: String(post.pid || post.id || ''),
    desc: String(post.content || ''),
    create_time: num(post.ct),
    share_url: `https://h5.pipigx.com/pp/post/${post.pid || post.id}`,
    author: {
      sec_uid: String(u.id || post.mid || ''),
      uid: String(u.id || post.mid || ''),
      nickname: u.name || u.lt_name || '皮皮搞笑用户',
      unique_id: String(u.pyid || u.id || ''),
      eid: '',
      avatar: toHttps(Array.isArray(avatarArr) ? avatarArr[0] : ''),
      signature: u.sign || u.lt_sign || '',
    },
    stats: {
      digg: num(post.likes),
      comment: num(post.reviews),
      collect: 0,
      share: num(post.share),
      play: num(v?.playcnt),
    },
    cover: { url: images[0]?.url || toHttps(Array.isArray(v?.cover_urls) ? v.cover_urls[0] : ''), width: images[0]?.width || 540, height: images[0]?.height || 960 },
    music: emptyMusic(),
    images: [],
  };

  if (v) {
    const qualities = buildPipigxQualities(v);
    if (!qualities.length) throw new DouyinError('皮皮搞笑视频地址获取失败，请稍后重试', 'UPSTREAM', 502);
    const width = base.cover.width || 540;
    const height = base.cover.height || 960;
    return {
      ...base,
      type: 'video',
      duration: Math.round(num(v.dur) * 1000),
      video: {
        video_id: '',
        width,
        height,
        ratio: `${width}:${height}`,
        qualities,
        default_url: qualities[0].url,
      },
    };
  }
  if (images.length) return { ...base, type: 'images', duration: 0, video: null, images };
  throw new DouyinError('该皮皮搞笑帖子没有可下载的视频或图片', 'UNSUPPORTED_URL', 400);
}

export async function getPipigxPost(input, mid = '') {
  const raw = String(input || '').trim();
  let pid = '';
  let mId = String(mid || '');
  if (raw.startsWith('http')) {
    const p = parsePipigxUrl(raw);
    if (p) { pid = p.id; mId = mId || p.mid; }
    else {
      const r = await resolvePipigx(raw);
      pid = r.id; mId = mId || r.mid;
    }
  } else if (/^\d{6,20}$/.test(raw)) {
    pid = raw;
  } else {
    const r = await resolvePipigx(raw);
    pid = r.id; mId = mId || r.mid;
  }

  let j = await fetchContent(pid, mId);
  let post = j?.data?.post;
  if ((!post || typeof post !== 'object') && !mId) {
    j = await fetchContent(pid, '');
    post = j?.data?.post;
  }
  if (!post || typeof post !== 'object') {
    throw new DouyinError('皮皮搞笑帖子不存在、已删除或暂不可见', 'UPSTREAM_NOT_FOUND', 404);
  }

  let user = j?.data?.user;
  if ((!user || !user.name) && post.mid) {
    const j2 = await fetchContent(pid, String(post.mid));
    if (j2?.data?.post) { post = j2.data.post; user = j2.data.user || user; }
  }
  return normalizePost(post, user);
}
