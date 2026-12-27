import { DouyinError, timeoutSignal } from './douyin.js';
import {
  BROWSER_UA, extractHttpUrls, followRedirects, hostMatches, num, toHttps, emptyMusic,
} from './parse-utils.js';

const BILI_HOSTS = ['bilibili.com', 'b23.tv', 'bili2233.cn', 'bili.im', 'hdslb.com'];
const BV_RE = /^BV[0-9A-Za-z]{10}$/;

export const isBilibiliHost = (host) => hostMatches(host, BILI_HOSTS);

export function extractBilibiliUrl(text) {
  return extractHttpUrls(text).find((u) => {
    try { return isBilibiliHost(new URL(u).hostname); } catch { return false; }
  }) || '';
}

export function parseBilibiliUrl(raw) {
  let url;
  try { url = new URL(raw); } catch { return null; }
  const host = url.hostname.toLowerCase();
  if (!isBilibiliHost(host)) return null;

  if (url.searchParams.get('fid')) return null;
  const bvidPath = url.pathname.match(/(?:\/video\/|^\/)(BV[0-9A-Za-z]{10})/i);
  const bvidParam = url.searchParams.get('bvid');
  const bvid = bvidPath?.[1] || (bvidParam && BV_RE.test(bvidParam) ? bvidParam : '');
  const page = Math.max(1, parseInt(url.searchParams.get('p') || '1', 10) || 1);
  if (bvid) return { platform: 'bilibili', type: 'video', id: bvid, page, url: raw };

  const avPath = url.pathname.match(/\/video\/av(\d+)/i);
  const aidParam = url.searchParams.get('aid') || url.searchParams.get('av');
  const aid = avPath?.[1] || (aidParam && /^\d{1,12}$/.test(aidParam) ? aidParam : '');
  if (aid) return { platform: 'bilibili', type: 'video', id: `av${aid}`, page, url: raw };
  return null;
}

function isBiliShort(url) {
  try {
    const h = new URL(url).hostname.toLowerCase();
    return h === 'b23.tv' || h.endsWith('.b23.tv') || h === 'bili2233.cn' || h === 'bili.im';
  } catch { return false; }
}

export async function resolveBilibili(text) {
  const input = String(text || '').trim();
  if (!input) throw new DouyinError('请粘贴 B 站视频链接或分享口令', 'BAD_INPUT', 400);
  if (input.length > 2000) throw new DouyinError('内容过长，请只粘贴分享口令或链接', 'BAD_INPUT', 400);

  // Pure BV / av number also accepted when pasted directly.
  if (BV_RE.test(input)) return { platform: 'bilibili', type: 'video', id: input, page: 1, url: `https://www.bilibili.com/video/${input}` };
  if (/^av\d{1,12}$/i.test(input)) {
    return { platform: 'bilibili', type: 'video', id: input.toLowerCase(), page: 1, url: `https://www.bilibili.com/video/${input.toLowerCase()}` };
  }

  const url = parseBilibiliUrl(input)?.url || extractBilibiliUrl(input);
  if (!url) throw new DouyinError('没有找到 B 站视频链接，请检查是否复制完整', 'BAD_INPUT', 400);

  let direct = parseBilibiliUrl(url);
  if (direct && !isBiliShort(url)) return direct;

  // b23.tv/BVxxx sometimes appears directly in short links.
  try {
    const pathBv = new URL(url).pathname.match(/^\/(BV[0-9A-Za-z]{10})$/);
    if (pathBv) return { platform: 'bilibili', type: 'video', id: pathBv[1], page: 1, url: `https://www.bilibili.com/video/${pathBv[1]}` };
  } catch { /* ignore */ }

  const finalUrl = await followRedirects(url, { domains: BILI_HOSTS, headers: { Referer: 'https://www.bilibili.com/' }, maxHops: 5 });
  direct = parseBilibiliUrl(finalUrl);
  if (direct) return direct;
  throw new DouyinError('链接不是 B 站视频（暂支持 /video/BV 或 /video/av 作品链接）', 'UNSUPPORTED_URL', 400);
}

/* ------------------------------------------------------------------ */
/* API calls                                                           */
/* ------------------------------------------------------------------ */

async function guestCookie() {
  try {
    const res = await fetch('https://api.bilibili.com/x/frontend/finger/spi', {
      headers: { 'user-agent': BROWSER_UA, Referer: 'https://www.bilibili.com/' },
      signal: timeoutSignal(6000),
    });
    const j = await res.json().catch(() => null);
    const b3 = j?.data?.b_3;
    const b4 = j?.data?.b_4 || '';
    if (b3) return `buvid3=${b3}; buvid4=${b4}`;
  } catch { /* ignore */ }
  return `buvid3=${crypto.randomUUID().toUpperCase()}infoc`;
}

async function fetchJson(url, cookie, referer, timeout = 10000) {
  let res;
  try {
    res = await fetch(url, {
      headers: { 'user-agent': BROWSER_UA, Referer: referer, Origin: 'https://www.bilibili.com', Accept: 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
      signal: timeoutSignal(timeout),
    });
  } catch {
    throw new DouyinError('B 站接口连接超时，请稍后重试', 'UPSTREAM_TIMEOUT', 504);
  }
  if (res.status === 412 || res.status === 403) throw new DouyinError('B 站触发了风控校验，请稍后重试', 'UPSTREAM_BLOCKED', 502);
  if (!res.ok) throw new DouyinError('B 站接口请求失败，请稍后重试', 'UPSTREAM', 502);
  const j = await res.json().catch(() => null);
  if (!j || typeof j !== 'object') throw new DouyinError('B 站接口返回异常，请稍后重试', 'UPSTREAM', 502);
  return j;
}

const QUALITY_HEIGHT = { 127: 4320, 126: 2160, 120: 2160, 116: 1080, 112: 1080, 80: 1080, 74: 720, 64: 720, 32: 480, 16: 360, 6: 240 };

export async function getBilibiliVideo(input, pageHint = 1) {
  let raw = String(input || '').trim();
  let page = pageHint;
  if (/^https?:\/\//i.test(raw) || raw.includes('bilibili') || raw.includes('b23.tv')) {
    const p = parseBilibiliUrl(raw);
    if (!p) throw new DouyinError('B 站作品链接不正确', 'BAD_INPUT', 400);
    raw = p.id;
    page = p.page || 1;
  } else {
    raw = raw.replace(/^bvid=/i, '');
  }

  const isBv = BV_RE.test(raw);
  const isAv = /^av\d{1,12}$/i.test(raw);
  if (!isBv && !isAv) throw new DouyinError('B 站 BV/av 号不正确', 'BAD_INPUT', 400);
  const param = isBv ? `bvid=${encodeURIComponent(raw)}` : `aid=${encodeURIComponent(raw.replace(/^av/i, ''))}`;

  let cookie = await guestCookie();
  const viewUrl = `https://api.bilibili.com/x/web-interface/view?${param}`;
  let view = await fetchJson(viewUrl, cookie, 'https://www.bilibili.com/');
  if (view.code === -352 || view.code === -412 || view.code === -401) {
    cookie = await guestCookie();
    view = await fetchJson(viewUrl, cookie, 'https://www.bilibili.com/');
  }
  if (view.code !== 0 || !view.data) {
    const msg = view.code === -404 || view.code === 62002 ? '视频不存在、已删除或暂不公开' : `B 站详情获取失败（${view.code ?? '未知错误'}）`;
    throw new DouyinError(msg, view.code === -404 ? 'NOT_FOUND' : 'UPSTREAM', view.code === -404 ? 404 : 502);
  }

  const d = view.data;
  const pages = Array.isArray(d.pages) && d.pages.length ? d.pages : [{ cid: d.cid, page: 1, part: d.title, duration: d.duration }];
  const pageItem = pages[Math.min(pages.length - 1, Math.max(0, page - 1))] || pages[0];
  const bvid = d.bvid || (isBv ? raw : '');
  const cid = pageItem.cid || d.cid;
  const referer = `https://www.bilibili.com/video/${bvid || `av${d.aid}`}`;

  const playUrl = 'https://api.bilibili.com/x/player/playurl?otype=json&fnver=0&fnval=3&player=3'
    + `&qn=112&${bvid ? `bvid=${encodeURIComponent(bvid)}` : `aid=${encodeURIComponent(d.aid)}`}&cid=${encodeURIComponent(cid)}&platform=html5&high_quality=1`;
  const play = await fetchJson(playUrl, cookie, referer).catch(() => null);
  const pd = play?.code === 0 ? play.data : null;
  const durl = Array.isArray(pd?.durl) ? pd.durl : [];
  const first = durl[0];
  if (!first?.url) throw new DouyinError('B 站播放地址获取失败，视频可能需要登录或已下架', 'UPSTREAM', 502);

  const q = num(pd.quality || first.order) || 64;
  const idx = Array.isArray(pd.accept_quality) ? pd.accept_quality.indexOf(q) : -1;
  const label = (idx >= 0 && pd.accept_description?.[idx]) || `${QUALITY_HEIGHT[q] || q}P`;
  const height = QUALITY_HEIGHT[q] || 720;
  const qualities = [{
    quality: String(q),
    label: durl.length > 1 ? `${label}（分段 1/${durl.length}）` : label,
    url: toHttps(first.url),
    video_id: '',
    resolution: height,
    codec: 'H.264',
    bitrate: num(first.bandwidth) * 1000 || 0,
    watermark: false,
  }];

  const width = num(d.dimension?.width) || 1280;
  const videoH = num(d.dimension?.height) || height;
  const cover = toHttps(d.pic);
  return {
    platform: 'bilibili',
    id: bvid || `av${d.aid}`,
    type: 'video',
    desc: [d.title, pages.length > 1 ? `P${pageItem.page || page}：${pageItem.part || ''}` : '', d.desc].filter(Boolean).join('\n'),
    create_time: num(d.pubdate || d.ctime),
    share_url: referer,
    author: {
      sec_uid: '',
      uid: String(d.owner?.mid || ''),
      nickname: d.owner?.name || '',
      unique_id: '',
      eid: String(d.owner?.mid || ''),
      avatar: toHttps(d.owner?.face),
      signature: '',
    },
    stats: {
      digg: num(d.stat?.like),
      comment: num(d.stat?.reply || d.stat?.danmaku),
      collect: num(d.stat?.favorite || d.stat?.coin),
      share: num(d.stat?.share),
      play: num(d.stat?.view),
    },
    cover: { url: cover, width, height: videoH },
    dynamic_cover: '',
    duration: num(durl.length > 1 && first.length ? first.length : pageItem.duration || d.duration) * 1000,
    music: emptyMusic(),
    video: {
      video_id: '',
      width,
      height: videoH,
      ratio: videoH && width ? `${width}:${videoH}` : '',
      qualities,
      default_url: qualities[0].url,
    },
    images: [],
  };
}
