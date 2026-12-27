import { DouyinError, timeoutSignal } from './douyin.js';
import {
  BROWSER_UA, num, toHttps, extractHttpUrls, hostMatches, followRedirects, decodeHtmlEntities, emptyMusic,
} from './parse-utils.js';

const WEIBO_HOSTS = ['weibo.com', 'weibo.cn', 't.cn'];
const OID_RE = /^\d+:\d+$/;

export const isWeiboHost = (host) => hostMatches(host, WEIBO_HOSTS);

export function extractWeiboUrl(text) {
  return extractHttpUrls(text).find((u) => {
    try { return isWeiboHost(new URL(u).hostname); } catch { return false; }
  }) || '';
}

export function parseWeiboUrl(raw) {
  let url;
  try { url = new URL(raw); } catch { return null; }
  if (!isWeiboHost(url.hostname)) return null;

  const fidParam = url.searchParams.get('fid');
  if (fidParam && OID_RE.test(fidParam)) {
    return { platform: 'weibo', type: 'video', id: `fid:${fidParam}`, url: url.toString() };
  }
  const tvPath = url.pathname.match(/\/tv\/(?:show|v)\/([^/?#]+)/i);
  if (tvPath?.[1]) {
    const oid = decodeURIComponent(tvPath[1]);
    if (OID_RE.test(oid)) return { platform: 'weibo', type: 'video', id: `fid:${oid}`, url: `https://weibo.com/tv/show/${oid}` };
  }

  const pathBid = url.pathname.match(/^\/(?:status\/|detail\/|u\/\d+\/)?([A-Za-z0-9]{6,20})\/?$/);
  const userBid = url.pathname.match(/^\/\d+\/([A-Za-z0-9]{6,12})\/?$/);
  const id = userBid?.[1] || pathBid?.[1] || url.searchParams.get('id') || '';
  if (id && /^\d{15,16}$/.test(id)) {
    return { platform: 'weibo', type: 'video', id: `mid:${id}`, url: url.toString() };
  }
  if (id && /^[A-Za-z0-9]{6,12}$/.test(id) && !['login', 'signup', 'search', 'hot'].includes(id.toLowerCase())) {
    return { platform: 'weibo', type: 'video', id, url: url.toString() };
  }
  return null;
}

export async function resolveWeibo(text) {
  const input = String(text || '').trim();
  if (!input) throw new DouyinError('请粘贴微博分享口令或链接', 'BAD_INPUT', 400);
  if (input.length > 2000) throw new DouyinError('内容过长，请只粘贴分享口令或链接', 'BAD_INPUT', 400);

  if (OID_RE.test(input)) {
    return { platform: 'weibo', type: 'video', id: `fid:${input}`, url: `https://weibo.com/tv/show/${input}` };
  }
  const url = parseWeiboUrl(input)?.url || extractWeiboUrl(input);
  if (!url) throw new DouyinError('没有找到微博链接，请检查是否复制完整', 'BAD_INPUT', 400);

  let parsed = parseWeiboUrl(url);
  if (parsed) return parsed;

  const finalUrl = await followRedirects(url, {
    domains: [...WEIBO_HOSTS, 'video.weibo.com'],
    headers: { Referer: 'https://weibo.com/' },
    maxHops: 5,
  });
  parsed = parseWeiboUrl(finalUrl);
  if (parsed) return parsed;

  const fidM = finalUrl.match(/[?&]fid=(\d+:\d+)/);
  if (fidM) return { platform: 'weibo', type: 'video', id: `fid:${fidM[1]}`, url: `https://weibo.com/tv/show/${fidM[1]}` };
  throw new DouyinError('链接不是微博作品（暂支持微博正文链接与 tv/show 视频链接）', 'UNSUPPORTED_URL', 400);
}

/* ------------------------------------------------------------------ */
/* Detail                                                              */
/* ------------------------------------------------------------------ */

let cachedGuestCookie = { value: '', ts: 0 };
async function fetchVisitorSub() {
  const common = {
    'user-agent': BROWSER_UA,
    'accept-language': 'zh-CN,zh;q=0.9',
  };
  try {
    const g = await fetch('https://visitor.passport.weibo.cn/visitor/genvisitor', {
      method: 'POST',
      headers: { ...common, 'Content-Type': 'application/x-www-form-urlencoded', Referer: 'https://weibo.com/' },
      body: `cb=gen_callback&fp=${encodeURIComponent('{"os":"1","browser":"Chrome124","screen":"1920,1080"}')}`,
      signal: timeoutSignal(8000),
    });
    const text = await g.text();
    const tid = text.match(/"tid"\s*:\s*"([^"]+)"/)?.[1];
    if (!tid) return '';
    const u = `https://visitor.passport.weibo.cn/visitor/visitor?a=incarnate&t=${encodeURIComponent(tid)}&w=2&c=100&gc=&cb=cross_domain&from=weibo&_rand=${Math.random().toFixed(6)}`;
    const r = await fetch(u, { headers: { ...common, Referer: 'https://weibo.com/' }, signal: timeoutSignal(8000) });
    const body = await r.text();
    const sub = body.match(/"sub"\s*:\s*"([^"]+)"/)?.[1] || '';
    const subp = body.match(/"subp"\s*:\s*"([^"]+)"/)?.[1] || '';
    await r.body?.cancel().catch(() => {});
    return sub ? `SUB=${sub}${subp ? `; SUBP=${subp}` : ''}` : '';
  } catch {
    return '';
  }
}

async function guestCookie(force = false) {
  if (!force && cachedGuestCookie.value && Date.now() - cachedGuestCookie.ts < 30 * 60 * 1000) return cachedGuestCookie.value;
  const subCk = await fetchVisitorSub();
  let baseCk = '';
  try {
    const res = await fetch('https://weibo.com/ajax/side/hotSearch', {
      headers: { 'user-agent': BROWSER_UA, Referer: 'https://weibo.com/' },
      signal: timeoutSignal(5000),
    });
    const sc = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
    baseCk = sc.map((s) => s.split(';')[0]).join('; ');
    await res.body?.cancel().catch(() => {});
  } catch { /* optional */ }
  const value = [subCk, baseCk].filter(Boolean).join('; ');
  if (value) cachedGuestCookie = { value, ts: Date.now() };
  return value;
}

async function getJson(url, cookie, referer, method = 'GET', body) {
  try {
    const res = await fetch(url, {
      method,
      redirect: 'manual',
      headers: {
        'user-agent': BROWSER_UA,
        'accept-language': 'zh-CN,zh;q=0.9',
        Accept: 'application/json, text/plain, */*',
        Referer: referer,
        'X-Requested-With': 'XMLHttpRequest',
        'Sec-Fetch-Dest': 'empty',
        'Sec-Fetch-Mode': 'cors',
        'Sec-Fetch-Site': 'cross-site',
        ...(cookie ? { Cookie: cookie } : {}),
        ...(method !== 'GET' ? { Origin: 'https://weibo.com' } : {}),
        ...(body ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
      },
      ...(body ? { body } : {}),
      signal: timeoutSignal(10000),
    });
    if (!res.ok) { await res.body?.cancel().catch(() => {}); return null; }
    const j = await res.json().catch(() => null);
    return j && typeof j === 'object' ? j : null;
  } catch {
    return null;
  }
}

const Q_ORDER = ['2K', '4K', '1080P', '720P', '480P', '360P'];
function qualityRank(label) {
  const u = String(label).toUpperCase();
  const idx = Q_ORDER.findIndex((k) => u.includes(k));
  if (idx >= 0) return idx;
  const m = u.match(/(\d{3,4})P/);
  return m ? (2160 - Number(m[1])) / 100 + 10 : 99;
}
function heightFromLabel(label) {
  const u = String(label).toUpperCase();
  if (u.includes('4K')) return 2160;
  if (u.includes('2K')) return 1440;
  const m = u.match(/(\d{3,4})P/);
  return m ? Number(m[1]) : 720;
}

function videoFromUrls(urlsMap) {
  const entries = Object.entries(urlsMap || {}).filter(([, u]) => typeof u === 'string' && u);
  entries.sort(([a], [b]) => qualityRank(a) - qualityRank(b));
  return entries.map(([label, u], i) => ({
    quality: String(label),
    label: String(label),
    url: toHttps(u),
    video_id: '',
    resolution: heightFromLabel(label),
    codec: 'H.264',
    bitrate: 0,
    watermark: false,
    _default: i === 0,
  }));
}

function baseResult(extra) {
  return {
    platform: 'weibo',
    id: '',
    desc: '',
    create_time: 0,
    share_url: '',
    author: { sec_uid: '', uid: '', nickname: '', unique_id: '', eid: '', avatar: '', signature: '' },
    stats: { digg: 0, comment: 0, collect: 0, share: 0, play: 0 },
    cover: { url: '', width: 1280, height: 720 },
    duration: 0,
    music: emptyMusic(),
    images: [],
    video: null,
    ...extra,
  };
}

function cleanQualities(qualities) {
  return qualities.map(({ _default, ...q }) => q);
}

function makeVideoResult(base, qualities, width, height, durMs) {
  const clean = cleanQualities(qualities);
  const w = width || 1280;
  const h = height || qualities[0]?.resolution || 720;
  return {
    ...base,
    type: 'video',
    duration: durMs || 0,
    video: {
      video_id: '',
      width: w,
      height: h,
      ratio: w && h ? `${w}:${h}` : '',
      qualities: clean,
      default_url: clean[0].url,
    },
  };
}

async function fetchComponent(oid, cookie) {
  const body = `data=${encodeURIComponent(JSON.stringify({ Component_Play_Playinfo: { oid: String(oid) } }))}`;
  return getJson(
    `https://weibo.com/tv/api/component?page=${encodeURIComponent('/tv/show/' + oid)}`,
    cookie,
    `https://weibo.com/tv/show/${oid}`,
    'POST',
    body,
  );
}

function componentToResult(pi, oid) {
  if (!pi) return null;
  const qualities = videoFromUrls(pi.urls);
  if (!qualities.length) return null;
  return makeVideoResult(baseResult({
    id: oid,
    desc: pi.title || pi.text || '',
    create_time: pi.real_date ? Math.floor(Date.parse(pi.real_date) / 1000) || 0 : 0,
    share_url: `https://weibo.com/tv/show/${oid}`,
    author: {
      sec_uid: String(pi.author_id || ''),
      uid: String(pi.author_id || ''),
      nickname: pi.author || '',
      unique_id: '',
      eid: '',
      avatar: toHttps(pi.avatar),
      signature: '',
    },
    stats: {
      digg: num(pi.attitudes_count),
      comment: num(pi.comments_count),
      collect: 0,
      share: num(pi.reposts_count),
      play: num(pi.play_count),
    },
    cover: { url: toHttps(pi.cover_image), width: 1280, height: 720 },
  }), qualities, 1280, heightFromLabel(qualities[0].label), num(pi.duration_time) * 1000);
}

export async function getWeiboStatus(input) {
  const raw = String(input?.url || input || '').trim();
  let parsed = raw.startsWith('http') ? parseWeiboUrl(raw) : null;
  if (!parsed && raw && !raw.startsWith('fid:') && !raw.startsWith('mid:') && !/^[A-Za-z0-9]{6,20}$/.test(raw)) {
    parsed = await resolveWeibo(raw);
  }
  if (!parsed) {
    if (raw.startsWith('fid:')) parsed = { id: raw, url: `https://weibo.com/tv/show/${raw.slice(4)}` };
    else if (raw.startsWith('mid:')) parsed = { id: raw, url: `https://m.weibo.cn/status/${raw.slice(4)}` };
    else parsed = { id: raw, url: `https://weibo.com/status/${raw}` };
  }

  let cookie = await guestCookie();
  if (parsed.id.startsWith('fid:')) {
    const oid = parsed.id.slice(4);
    let comp = await fetchComponent(oid, cookie);
    let res = componentToResult(comp?.data?.Component_Play_Playinfo, oid);
    if (res) return res;
    cookie = await guestCookie(true);
    comp = await fetchComponent(oid, cookie);
    res = componentToResult(comp?.data?.Component_Play_Playinfo, oid);
    if (res) return res;
    throw new DouyinError('微博视频详情获取失败，请稍后重试', 'UPSTREAM_BLOCKED', 502);
  }

  const bid = parsed.id.replace(/^mid:/, '');
  let d = null;
  for (let round = 0; round < 2 && !d; round++) {
    const mApi = await getJson(
      `https://m.weibo.cn/statuses/show?id=${encodeURIComponent(bid)}`,
      cookie,
      `https://m.weibo.cn/detail/${encodeURIComponent(bid)}`,
    );
    if (mApi?.data?.id) { d = mApi.data; break; }
    const ajax = await getJson(`https://weibo.com/ajax/statuses/show?id=${encodeURIComponent(bid)}`, cookie, parsed.url);
    if (ajax?.data?.id || ajax?.id) { d = ajax.data || ajax; break; }
    cookie = await guestCookie(true);
  }
  if (!d) {
    throw new DouyinError('微博接口暂时拒绝游客访问，请稍后重试或使用视频播放页链接（weibo.com/tv/show/...）', 'UPSTREAM_BLOCKED', 502);
  }

  const pi = d.page_info;
  const base = baseResult({
    id: String(d.bid || d.mblogid || d.id || bid),
    desc: decodeHtmlEntities(d.text_raw || d.text || ''),
    create_time: d.created_at ? Math.floor(Date.parse(d.created_at) / 1000) || 0 : 0,
    share_url: `https://weibo.com/status/${d.bid || bid}`,
    author: {
      sec_uid: String(d.user?.id || ''),
      uid: String(d.user?.id || ''),
      nickname: d.user?.screen_name || '',
      unique_id: '',
      eid: '',
      avatar: toHttps(d.user?.avatar_hd || d.user?.avatar_large || d.user?.profile_image_url),
      signature: d.user?.description || '',
    },
    stats: {
      digg: num(d.attitudes_count),
      comment: num(d.comments_count),
      collect: num(d.favorites_count),
      share: num(d.reposts_count),
      play: num(pi?.play_count || pi?.media_info?.online_users_number),
    },
  });

  if (pi && (pi.type === 'video' || pi.media_info || pi.oid)) {
    let qualities = videoFromUrls(pi.media_info?.urls);
    if (!qualities.length) {
      const mi = pi.media_info || {};
      const candidates = [
        mi.mp4_720p_mp4 ? ['720', '720P', 720, mi.mp4_720p_mp4] : null,
        mi.stream_url_hd || mi.hd_url ? ['hd', '高清', 720, mi.stream_url_hd || mi.hd_url] : null,
        mi.stream_url ? ['sd', '标清', 540, mi.stream_url] : null,
      ].filter(Boolean);
      const seenQ = new Set();
      const fallbackUrls = [];
      for (const [qKey, qLabel, resH, u] of candidates) {
        if (seenQ.has(u)) continue;
        seenQ.add(u);
        fallbackUrls.push({ quality: qKey, label: qLabel, url: toHttps(u), video_id: '', resolution: resH, codec: 'H.264', bitrate: 0, watermark: false });
      }
      qualities = fallbackUrls;
    }
    if (qualities.length) {
      return makeVideoResult(
        { ...base, cover: { url: toHttps(pi.page_pic?.url || pi.thumbnail || d.pics?.[0]?.large?.url), width: num(pi.width) || 1280, height: num(pi.height) || 720 } },
        qualities,
        num(pi.width) || 1280,
        num(pi.height) || 720,
        Math.round(num(pi.media_info?.duration || pi.duration) * 1000),
      );
    }
    if (pi.oid && OID_RE.test(String(pi.oid))) {
      const comp = await fetchComponent(pi.oid, cookie);
      const res = componentToResult(comp?.data?.Component_Play_Playinfo, String(pi.oid));
      if (res) {
        return { ...res, id: base.id, desc: base.desc || res.desc, author: base.author.nickname ? base.author : res.author };
      }
    }
  }

  const imgMap = {};
  if (d.pic_infos && typeof d.pic_infos === 'object') Object.assign(imgMap, d.pic_infos);
  const imgs = [];
  if (Array.isArray(d.pics)) {
    for (const p of d.pics) {
      const info = (p.pid && imgMap[p.pid]) || {};
      const orig = info.original || info.largest || info.large;
      const url = toHttps(orig?.url || p.original?.url || p.large?.url || p.url);
      if (url) imgs.push({ url, download_url: url, width: num(orig?.width || p.large?.width), height: num(orig?.height || p.large?.height) });
    }
  } else {
    for (const info of Object.values(imgMap)) {
      const orig = info.original || info.largest || info.large;
      const url = toHttps(orig?.url);
      if (url) imgs.push({ url, download_url: url, width: num(orig?.width), height: num(orig?.height) });
    }
  }
  if (imgs.length) {
    return { ...base, type: 'images', cover: { url: imgs[0].url, width: imgs[0].width || 1280, height: imgs[0].height || 1280 }, images: imgs };
  }

  throw new DouyinError('这条微博没有可下载的视频或图片，或微博拒绝游客访问', 'UPSTREAM_BLOCKED', 502);
}
