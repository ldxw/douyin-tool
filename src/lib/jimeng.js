import { DouyinError, timeoutSignal } from './douyin.js';
import {
  BROWSER_UA, num, toHttps, extractHttpUrls, hostMatches, followRedirects, emptyMusic,
} from './parse-utils.js';

const JIMENG_HOSTS = ['jimeng.jianying.com', 'v.jimeng.aiseet.atry.com'];
const ITEM_API = 'https://jimeng.jianying.com/mweb/v1/get_item_info?aid=513695&web_version=7.5.0&da_version=3.3.43';

export const isJimengHost = (host) => hostMatches(host, JIMENG_HOSTS);

export function extractJimengUrl(text) {
  return extractHttpUrls(text).find((u) => {
    try { return isJimengHost(new URL(u).hostname); } catch { return false; }
  }) || '';
}

function itemIdFromUrlString(raw) {
  try {
    const u = new URL(String(raw || ''));
    if (!isJimengHost(u.hostname)) return '';
    const qid = u.searchParams.get('item_id') || u.searchParams.get('id') || '';
    if (/^\d{16,22}$/.test(qid)) return qid;
    const parts = u.pathname.split('/').filter(Boolean);
    const last = parts[parts.length - 1] || '';
    return /^\d{16,22}$/.test(last) ? last : '';
  } catch { return ''; }
}

export function parseJimengUrl(raw) {
  try {
    const u = new URL(String(raw || ''));
    if (!isJimengHost(u.hostname)) return null;
    const id = itemIdFromUrlString(u.toString());
    if (!id) return null;
    return { platform: 'jimeng', type: 'video', id, url: u.toString() };
  } catch { return null; }
}

export async function resolveJimeng(text) {
  const input = String(text || '').trim();
  if (!input) throw new DouyinError('请粘贴即梦作品分享链接', 'BAD_INPUT', 400);
  if (input.length > 2000) throw new DouyinError('内容过长，请只粘贴分享口令或链接', 'BAD_INPUT', 400);

  if (/^\d{16,22}$/.test(input)) {
    return { platform: 'jimeng', type: 'video', id: input, url: `https://jimeng.jianying.com/ai-tool/detail/${input}` };
  }

  const url = extractJimengUrl(input);
  if (!url) throw new DouyinError('没有找到即梦链接，请检查是否复制完整', 'BAD_INPUT', 400);

  const direct = parseJimengUrl(url);
  if (direct) return direct;

  const finalUrl = await followRedirects(url, {
    domains: JIMENG_HOSTS,
    headers: { Referer: 'https://jimeng.jianying.com/' },
    maxHops: 6,
  });
  const resolved = parseJimengUrl(finalUrl);
  if (resolved) return resolved;
  throw new DouyinError('未能从链接中提取即梦作品 ID，请复制 App 或网页内的完整分享链接', 'UNSUPPORTED_URL', 400);
}

async function fetchItemOnce(id, cookie = '') {
  const res = await fetch(ITEM_API, {
    method: 'POST',
    headers: {
      'user-agent': BROWSER_UA,
      'content-type': 'application/json',
      Accept: 'application/json, text/plain, */*',
      Origin: 'https://jimeng.jianying.com',
      Referer: 'https://jimeng.jianying.com/ai-tool/explore',
      ...(cookie ? { Cookie: cookie } : {}),
    },
    body: JSON.stringify({
      published_item_id: id,
      image_info: { format: 'webp', height: 2048, width: 2048 },
    }),
    signal: timeoutSignal(12000),
  });
  if (!res.ok) { await res.body?.cancel().catch(() => {}); return null; }
  return res.json().catch(() => null);
}

async function guestCookie() {
  try {
    const res = await fetch('https://jimeng.jianying.com/ai-tool/explore', {
      headers: { 'user-agent': BROWSER_UA, Accept: 'text/html' },
      signal: timeoutSignal(8000),
    });
    await res.body?.cancel().catch(() => {});
    const parts = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
    return parts.map((s) => s.split(';')[0]).filter(Boolean).join('; ');
  } catch { return ''; }
}

function pickCover(map, fallback) {
  const m = map && typeof map === 'object' ? map : {};
  return toHttps(m['1080'] || m.original || m['720'] || m['2400'] || m['4096'] || fallback || '');
}

function normalizeItem(detail, id) {
  const ca = detail?.common_attr || {};
  if (!detail || ca.status === -1 || ca.review_info?.review_status === 0) return null;
  const author = detail.author || {};
  const st = detail.statistic || {};
  const desc = String(ca.description || ca.title || '').trim();
  const cover = pickCover(ca.cover_url_map, ca.cover_url);

  const base = {
    platform: 'jimeng',
    id: String(ca.published_item_id || ca.id || id),
    desc,
    create_time: num(ca.create_time),
    share_url: `https://jimeng.jianying.com/ai-tool/detail/${id}`,
    author: {
      sec_uid: String(author.sec_uid || ''),
      uid: String(author.uid || ''),
      nickname: author.name || '即梦创作者',
      unique_id: String(author.uid || ''),
      eid: '',
      avatar: toHttps(author.avatar_url || ''),
      signature: author.description || '',
    },
    stats: {
      digg: num(st.digg_num || st.like_num || st.favorite_num),
      comment: num(st.comment_num),
      collect: num(st.favorite_num),
      share: num(st.share_num),
      play: num(st.play_num),
    },
    cover: { url: cover, width: num(ca.cover_width) || 1080, height: num(ca.cover_height) || 1080 },
    duration: 0,
    music: emptyMusic(),
    images: [],
  };

  const video = detail.video || {};
  const origin = video.origin_video || {};
  const transcoded = video.transcoded_video && typeof video.transcoded_video === 'object' ? video.transcoded_video : {};
  const rawQualities = [];
  const tcOrigin = transcoded.origin;
  if (tcOrigin?.video_url) rawQualities.push({ label: '原画', resolution: num(tcOrigin.height) || 1080, ...tcOrigin });
  if (origin.video_url) {
    rawQualities.push({
      label: '原画',
      resolution: num(origin.height) || num(ca.cover_height) || 1080,
      video_url: origin.video_url,
      width: origin.width,
      height: origin.height,
      br: origin.br || origin.bitrate,
      fps: origin.fps,
      format: origin.format,
      size: origin.size,
      isOrigin: true,
    });
  }
  for (const [key, item] of Object.entries(transcoded)) {
    if (!item || typeof item !== 'object' || !item.video_url || key === 'origin') continue;
    const h = num(item.height) || num((key.match(/(\d+)/) || [])[1]) || 720;
    rawQualities.push({ ...item, label: `${h}P`, resolution: h });
  }

  // Deduplicate by URL, put the highest resolution / original first.
  const seen = new Set();
  const sorted = rawQualities
    .filter((q) => { const u = toHttps(q.video_url); if (!u || seen.has(u)) return false; seen.add(u); return true; })
    .sort((a, b) => (b.isOrigin ? 1 : 0) - (a.isOrigin ? 1 : 0) || num(b.resolution) - num(a.resolution) || num(b.br) - num(a.br));

  if (sorted.length) {
    const w = num(origin.width) || num(ca.cover_width) || sorted[0].resolution || 1080;
    const h = num(origin.height) || num(ca.cover_height) || 1080;
    const qualities = sorted.map((q, i) => ({
      quality: i === 0 ? 'hd' : `q${i}`,
      label: i === 0 ? `无水印原画${q.resolution ? ` ${q.resolution}P` : ''}` : (q.label || `线路 ${i + 1}`),
      url: toHttps(q.video_url),
      video_id: String(video.video_id || ''),
      resolution: num(q.resolution || q.height) || h,
      codec: String(q.format || 'H.264').toUpperCase().includes('265') ? 'H.265' : 'H.264',
      bitrate: Math.round(num(q.br) / (num(q.br) > 100000 ? 1000 : 1)),
      watermark: false,
    }));
    const durMs = num(video.duration_ms) || Math.round(num(video.duration) * 1000) || num(sorted[0].duration_ms);
    return {
      ...base,
      type: 'video',
      duration: durMs,
      video: {
        video_id: String(video.video_id || ''),
        width: w,
        height: h,
        ratio: w && h ? `${w}:${h}` : '',
        qualities,
        default_url: qualities[0].url,
      },
    };
  }

  const large = Array.isArray(detail.image?.large_images) ? detail.image.large_images : [];
  const images = [];
  const seenImg = new Set();
  for (const im of large) {
    const u = toHttps(im?.image_url || im?.download_url || '');
    if (!u || seenImg.has(u)) continue;
    seenImg.add(u);
    images.push({ url: u, download_url: u, width: num(im.width), height: num(im.height) });
  }
  if (!images.length && cover) images.push({ url: cover, download_url: cover, width: num(ca.cover_width), height: num(ca.cover_height) });
  if (images.length) {
    const w = images[0].width || 1080;
    const h = images[0].height || 1080;
    return {
      ...base,
      type: 'images',
      cover: { url: cover || images[0].url, width: w, height: h },
      images,
    };
  }
  return null;
}

export async function getJimengItem(input) {
  const raw = String(input || '').trim();
  let id = '';
  if (raw.startsWith('http')) id = parseJimengUrl(raw)?.id || (await resolveJimeng(raw)).id;
  else if (/^\d{16,22}$/.test(raw)) id = raw;
  else id = (await resolveJimeng(raw)).id;

  let json = await fetchItemOnce(id).catch(() => null);
  if (json && String(json.ret) !== '0') {
    // Some endpoints only check a guest ttwid cookie; retry once with one.
    const ck = await guestCookie();
    if (ck) json = await fetchItemOnce(id, ck).catch(() => json);
  }
  if (json && String(json.ret) === '0' && json.data) {
    const result = normalizeItem(json.data, id);
    if (result) return result;
  }
  const msg = String(json?.errmsg || '');
  if (/not exist/i.test(msg)) throw new DouyinError('即梦作品不存在、未公开分享或已被删除', 'NOT_FOUND', 404);
  throw new DouyinError(`即梦作品解析失败${msg ? `：${msg.slice(0, 60)}` : '，作品可能未公开分享'}`, 'UPSTREAM_BLOCKED', 502);
}
