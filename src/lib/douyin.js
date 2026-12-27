import { Abogus, encodeLoose, encodeStrict } from './abogus.js';
import { signUrl } from './secsdk.js';
import { DEVICE, webParams } from './device.js';
import { SEEDS } from '../seeds.js';
import { LIVE_GUARD } from '../live-guard.js';
import { normalizeHotList } from './hot.js';

export const WWW = 'https://www.douyin.com';
export const LIVE = 'https://live.douyin.com';
const MOBILE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';

export class DouyinError extends Error {
  constructor(message, code = 'DOUYIN_ERROR', status = 502) {
    super(message);
    this.name = 'DouyinError';
    this.code = code;
    this.status = status;
  }
}

// timeoutSignal() is missing on some edge runtimes (EdgeOne Pages). Build
// the same thing from AbortController + setTimeout, which every runtime has.
export function timeoutSignal(ms) {
  const controller = new AbortController();
  setTimeout(() => controller.abort(new DOMException('The operation was aborted.', 'AbortError')), ms);
  return controller.signal;
}

const seedState = SEEDS.map((s) => ({ ...s, fails: 0, lastOk: 0 }));

// Least-failed / least-recently-successful seed goes first.
// A successful call moves that seed to the end of the queue; a failed call
// raises its fail count so it drops behind healthy seeds.
function orderedSeeds() {
  return [...seedState].sort((a, b) => a.fails - b.fails || a.lastOk - b.lastOk);
}

function nextSeed() {
  return orderedSeeds()[0];
}

export function seedHealth() {
  return seedState.map((s) => ({ id: s.id, fails: s.fails, last_ok: s.lastOk }));
}

function markSeed(seed, ok) {
  if (!seed) return;
  if (ok) {
    seed.fails = 0;
    seed.lastOk = Date.now();
  } else {
    seed.fails = Math.min(seed.fails + 1, 20);
  }
}

const randomToken = (n = 128) => {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  let out = '';
  const buf = new Uint8Array(n);
  crypto.getRandomValues(buf);
  for (let i = 0; i < n; i++) out += chars[buf[i] & 63];
  return out;
};

function cookieHeader(seed, live = false) {
  let value = `ttwid=${seed.ttwid}; UIFID_TEMP=${seed.uifid}`;
  if (live) {
    for (const [k, v] of Object.entries(LIVE_GUARD.cookies)) value += `; ${k}=${v}`;
  }
  return value;
}

function baseHeaders(seed, referer, live = false) {
  const headers = {
    accept: 'application/json, text/plain, */*',
    'accept-language': 'zh-CN,zh;q=0.9',
    'user-agent': DEVICE.ua,
    referer,
    uifid: seed.uifid,
    cookie: cookieHeader(seed, live),
    'sec-ch-ua': '"Chromium";v="150", "Google Chrome";v="150", "Not_A Brand";v="99"',
    'sec-ch-ua-mobile': '?0',
    'sec-ch-ua-platform': '"Windows"',
    'sec-fetch-dest': 'empty',
    'sec-fetch-mode': 'cors',
    'sec-fetch-site': 'same-site',
  };
  if (live) {
    headers.origin = LIVE;
    headers['x-secsdk-csrf-token'] = 'DOWNGRADE';
    headers['bd-ticket-guard-ree-public-key'] = LIVE_GUARD.publicKey;
    headers['bd-ticket-guard-version'] = '2';
    headers['bd-ticket-guard-web-version'] = '2';
    headers['bd-ticket-guard-web-sign-type'] = '0';
  }
  return headers;
}

/**
 * Sign and fetch a Douyin JSON endpoint.
 * www endpoints: full browser query + a_bogus + secsdk web signature.
 * live endpoints: live query + a_bogus + ticket-guard headers.
 */
export async function signedGet(path, {
  base = WWW,
  fields = [],
  referer = `${WWW}/`,
  live = false,
  sign = true,
  timeout = 20000,
  retries = 2,
} = {}) {
  let lastError;
  const attempts = Math.max(1, Math.min(retries + 1, seedState.length + 1));
  for (let attempt = 0; attempt < attempts; attempt++) {
    const seed = nextSeed();
    try {
      let pairs;
      if (live) {
        pairs = [...fields];
      } else {
        const web = webParams(DEVICE);
        pairs = [...web.slice(0, 3), ...fields, ...web.slice(3)];
        pairs.push(
          ['webid', seed.webid],
          ['uifid', seed.uifid],
          ['verifyFp', seed.svwebid || 'verify_'],
          ['fp', seed.svwebid || 'verify_'],
          ['msToken', randomToken()],
        );
      }
      const signer = new Abogus({
        host: live ? 'live.douyin.com' : 'www.douyin.com',
        ua: DEVICE.ua,
        geo: Abogus.geoFromDevice(DEVICE),
        platform: 'Win32',
      });
      const abogus = signer.signPairs(pairs, null);
      pairs.push(['a_bogus', abogus]);
      let url = `${base}${path}?${pairs.map(([k, v]) => `${k}=${encodeLoose(v)}`).join('&')}`;
      if (sign && !live) url = signUrl(url, { uifid: seed.uifid });

      const res = await fetch(url, {
        headers: baseHeaders(seed, referer, live),
        signal: timeoutSignal(timeout),
        redirect: 'follow',
      });
      const text = await res.text();
      if (!res.ok) throw new DouyinError(`抖音接口 HTTP ${res.status}`, 'UPSTREAM_HTTP', 502);
      if (!text) throw new DouyinError('抖音返回空响应（访客凭证可能已失效）', 'EMPTY_RESPONSE', 502);
      let json;
      try { json = JSON.parse(text); } catch {
        throw new DouyinError('抖音返回非 JSON 数据', 'BAD_JSON', 502);
      }
      if (json.status_code && json.status_code !== 0) {
        const msg = json.status_msg || `status_code ${json.status_code}`;
        if (json.status_code === 2483) throw new DouyinError('该接口需要登录，暂不可用', 'LOGIN_REQUIRED', 502);
        const err = new DouyinError(`抖音接口错误：${msg}`, 'UPSTREAM_STATUS', 502);
        err.upstreamStatus = json.status_code;
        throw err;
      }
      markSeed(seed, true);
      return json;
    } catch (err) {
      markSeed(seed, false);
      lastError = err;
      if (attempt + 1 < attempts) await new Promise((r) => setTimeout(r, 120));
    }
  }
  if (lastError instanceof DouyinError) throw lastError;
  throw new DouyinError(`抖音接口请求失败：${lastError?.message || '未知错误'}`, 'UPSTREAM_FAIL', 502);
}

/* ------------------------------------------------------------------ */
/* Share link / URL parsing                                            */
/* ------------------------------------------------------------------ */

const cleanUrl = (s) => s.replace(/[，。,.!?！？)）\]】]+$/g, '');

// Only Douyin-owned hosts may be parsed or fetched. Without this allowlist an
// arbitrary URL pasted into /api/parse would be fetched by the Worker (SSRF /
// open proxy), and any host with a /video/<id> path would be treated as a work.
const DOUYIN_HOSTS = /(^|\.)(douyin\.com|iesdouyin\.com|amemv\.com)$/i;
export const isDouyinHost = (host) => DOUYIN_HOSTS.test(String(host || '').toLowerCase());
// Media CDN hosts are a wider set than share/page hosts (douyinvod.com etc.).
const DOUYIN_CDN_HOSTS = /(^|\.)(douyinvod\.com|douyinpic\.com|douyinstatic\.com|douyincdn\.com|zjcdn\.com|douyin\.com|iesdouyin\.com|amemv\.com)$/i;
export const isDouyinCdnHost = (host) => DOUYIN_CDN_HOSTS.test(String(host || '').toLowerCase());

export function extractUrl(text) {
  const matches = String(text || '').match(/https?:\/\/[^\s<>"']+/gi) || [];
  const cleaned = matches.map(cleanUrl);
  // Share text may contain unrelated links first; prefer the Douyin one.
  return cleaned.find((u) => {
    try { return isDouyinHost(new URL(u).hostname); } catch { return false; }
  }) || cleaned[0] || '';
}

export function parseDouyinUrl(raw) {
  let url;
  try { url = new URL(raw); } catch { return null; }
  const host = url.hostname.toLowerCase();
  if (!isDouyinHost(host)) return null;
  let path = url.pathname;
  try { path = decodeURIComponent(path); } catch { /* keep raw path */ }

  if (host === 'live.douyin.com' || host === 'webcast.douyin.com') {
    const rid = path.split('/').filter(Boolean)[0];
    if (/^\d{5,}$/.test(rid || '')) return { type: 'live', web_rid: rid, url: raw };
  }
  const video = path.match(/\/(?:share\/)?(?:video|note)\/(\d{8,})/);
  if (video) return { type: 'video', id: video[1], url: raw };
  const modal = url.searchParams.get('modal_id');
  if (modal && /^\d{8,}$/.test(modal)) return { type: 'video', id: modal, url: raw };
  const user = path.match(/\/(?:share\/)?user\/([A-Za-z0-9_-]{20,})/);
  if (user) return { type: 'user', sec_uid: user[1], url: raw };
  return null;
}

/**
 * Follow v.douyin.com short links and return the final URL.
 * Redirects are followed manually so every hop stays on a Douyin host: with
 * `redirect: 'follow'` a short link could bounce the Worker to any external
 * site before we had a chance to reject it.
 */
export async function followShare(rawUrl) {
  let current = rawUrl;
  const deadline = Date.now() + 15000;
  for (let i = 0; i < 4; i++) {
    let parsed;
    try { parsed = new URL(current); } catch { return current; }
    if (!isDouyinHost(parsed.hostname)) return current;
    const left = deadline - Date.now();
    if (left < 500) break;
    const res = await fetch(current, {
      method: 'GET',
      redirect: 'manual',
      headers: {
        'user-agent': DEVICE.ua,
        accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'accept-language': 'zh-CN,zh;q=0.9',
      },
      signal: timeoutSignal(Math.min(8000, left)),
    });
    const location = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && location) {
      try { current = new URL(location, current).toString(); } catch { return current; }
      continue;
    }
    const body = await res.text();
    const meta = body.match(/https?:\/\/(?:www\.)?(?:douyin|iesdouyin)\.com\/[^\s"'<>]+/i);
    if (meta && meta[0] !== current) {
      current = meta[0];
      continue;
    }
    break;
  }
  return current;
}

async function resolveLiveReflow(rawUrl) {
  let url;
  try { url = new URL(rawUrl); } catch { return null; }
  const host = url.hostname.toLowerCase();
  let path = url.pathname;
  try { path = decodeURIComponent(path); } catch { /* keep raw path */ }
  const reflow = path.match(/\/webcast\/reflow\/(\d{8,})/);
  if (!reflow) return null;
  // The mobile share link redirects to webcast.amemv.com with the owner's
  // sec_user_id in the query. The web live endpoint is keyed by web_rid, so
  // resolve the anchor profile once to translate room_id/share link -> web_rid.
  if (!/(^|\.)amemv\.com$|(^|\.)douyin\.com$/i.test(host)) return null;
  // The reflow page itself carries the owner's public web_rid. Prefer it:
  // no extra profile request, and it also works when sec_user_id is stripped.
  try {
    const res = await fetch(rawUrl, {
      headers: { 'user-agent': MOBILE_UA, accept: 'text/html,application/xhtml+xml' },
      signal: timeoutSignal(10000),
    });
    if (res.ok) {
      const html = await res.text();
      // The page embeds this as plain JSON or as a doubly escaped JSON string
      // (\"webRid\":\"511980830409\"), so accept both shapes.
      const hit = html.match(/"webRid"\s*:\s*"(\d{5,})"/) || html.match(/webRid[^0-9]{0,16}(\d{5,})/);
      if (hit) return { type: 'live', web_rid: hit[1], room_id: reflow[1], url: rawUrl };
    }
  } catch { /* fall back to profile */ }

  const sec = url.searchParams.get('sec_user_id') || url.searchParams.get('sec_uid') || '';
  if (!/^MS4wLjABAAAA[A-Za-z0-9_-]+$/.test(sec)) return null;
  try {
    const resolved = await resolveUser(sec);
    const profile = await getProfile(resolved.sec_uid, { timeout: 12000, retries: 0 });
    if (profile?.web_rid && /^\d{5,}$/.test(profile.web_rid)) {
      return { type: 'live', web_rid: profile.web_rid, room_id: reflow[1], url: rawUrl };
    }
  } catch { /* fall through to unsupported URL */ }
  return null;
}

export async function resolveShare(text) {
  let input = String(text || '').trim();
  if (!input) throw new DouyinError('请粘贴抖音分享口令或作品链接', 'BAD_INPUT', 400);
  if (input.length > 2000) throw new DouyinError('内容过长，请只粘贴分享口令或链接', 'BAD_INPUT', 400);
  // Accept a bare host/path copied from the address bar.
  const bare = input.match(/^((?:www\.|v\.|live\.)?(?:douyin|iesdouyin)\.com\/\S+)$/i);
  if (bare) input = `https://${bare[1]}`;

  const direct = parseDouyinUrl(input);
  if (direct) return direct;

  const url = extractUrl(input);
  if (!url) {
    if (/^\d{8,}$/.test(input)) return { type: 'video', id: input, url: `${WWW}/video/${input}` };
    throw new DouyinError('没有找到抖音链接，请检查是否复制完整', 'BAD_INPUT', 400);
  }
  let urlHost = '';
  try { urlHost = new URL(url).hostname; } catch { /* handled below */ }
  if (!isDouyinHost(urlHost)) {
    throw new DouyinError('只支持抖音链接（douyin.com / v.douyin.com），其他站点不会访问', 'BAD_INPUT', 400);
  }

  const initial = parseDouyinUrl(url);
  if (initial && !/v\.douyin\.com/i.test(url)) return initial;

  let final;
  try {
    final = await followShare(url);
  } catch {
    throw new DouyinError('短链打开超时或网络异常，请稍后重试', 'UPSTREAM_TIMEOUT', 504);
  }
  const live = await resolveLiveReflow(final);
  if (live) return live;
  const parsed = parseDouyinUrl(final);
  if (parsed) return parsed;
  throw new DouyinError('链接已失效或不是抖音作品/用户/直播间', 'UNSUPPORTED_URL', 400);
}

/* ------------------------------------------------------------------ */
/* Normalizers                                                         */
/* ------------------------------------------------------------------ */

const pickUrl = (obj) => obj?.url_list?.[0] || '';
const num = (v) => (typeof v === 'number' ? v : Number(v) || 0);

function resolutionFromGear(gear = '', addr = {}) {
  const m = String(gear).match(/(?:normal_|low_)?(\d{3,4})(?:_|$)/);
  if (m) return Number(m[1]);
  const w = num(addr.width), h = num(addr.height);
  return w && h ? Math.min(w, h) : 0;
}

export function buildQualities(video = {}) {
  const out = [];
  const seen = new Set();
  const add = ({ url, label, bitrate = 0, codec = 'H.264', resolution = 0, watermark = false, video_id = '' }) => {
    if (!url) return;
    const key = `${url}|${label}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ url, label, bitrate, codec, resolution, watermark, video_id });
  };

  const baseAddr = video.play_addr || {};
  const baseRes = resolutionFromGear('', baseAddr) ||
    Math.min(num(baseAddr.width), num(baseAddr.height)) ||
    Math.min(num(video.width), num(video.height));
  add({
    url: pickUrl(baseAddr),
    label: `${baseRes || ''}${baseRes ? 'P' : ''} 默认`,
    bitrate: 0,
    codec: 'H.264',
    resolution: baseRes,
    watermark: false,
    video_id: video.play_addr?.uri || '',
  });

  for (const item of video.bit_rate || []) {
    const addr = item.play_addr || {};
    const resolution = resolutionFromGear(item.gear_name, addr);
    const codec = item.is_h265 ? 'H.265' : 'H.264';
    const bitrate = Math.round(num(item.bit_rate) / 1000);
    add({
      url: pickUrl(addr),
      label: `${resolution ? `${resolution}P ` : ''}${codec}${bitrate ? ` · ${bitrate}kbps` : ''}`,
      bitrate,
      codec,
      resolution,
      watermark: false,
      video_id: addr.uri || '',
    });
  }

  const h264 = video.play_addr_h264 || {};
  const h265 = video.play_addr_265 || {};
  add({ url: pickUrl(h264), label: 'H.264 兼容', codec: 'H.264', resolution: resolutionFromGear('', h264), video_id: h264.uri || '' });
  add({ url: pickUrl(h265), label: 'H.265 高清', codec: 'H.265', resolution: resolutionFromGear('', h265), video_id: h265.uri || '' });
  const dl = video.download_addr || {};
  add({
    url: pickUrl(dl),
    label: '带水印原片',
    codec: 'H.264',
    resolution: resolutionFromGear('', dl),
    watermark: true,
    video_id: dl.uri || '',
  });

  return out.sort((a, b) => (b.resolution - a.resolution) || (b.bitrate - a.bitrate));
}

// Douyin's CDN started rejecting requests without a douyin.com Referer. A
// browser cannot forge that header, so resolve the stable play endpoint (which
// redirects to a CDN URL that allows CORS and needs no Referer) on the Worker.
// Explicit non-H.265 clip URLs for mobile browsers without HEVC decoding (e.g. Edge Android):
// play_addr_h264 first, then bit_rate gears flagged !is_h265, then non-H.265 download_addr.
// These are real H.264 transcode files, unlike re-signing a play_addr uri that is HEVC.
export function pickLiveH264Urls(lv) {
  if (!lv || typeof lv !== 'object') return [];
  const out = [];
  const pushAddr = (addr) => {
    const list = Array.isArray(addr?.url_list) ? addr.url_list : [];
    for (const u of list) {
      if (typeof u === 'string' && /^https?:\/\//.test(u) && !out.includes(u) && out.length < 6) out.push(u);
    }
  };
  if (lv.play_addr_h264 && !lv.play_addr_h264.is_h265) pushAddr(lv.play_addr_h264);
  for (const br of Array.isArray(lv.bit_rate) ? lv.bit_rate : []) {
    if (br && !br.is_h265 && !br.is_bytevc1) pushAddr(br.play_addr);
  }
  if (lv.play_addr && !lv.is_h265) pushAddr(lv.play_addr);
  if (lv.download_addr && !lv.download_addr.is_h265) pushAddr(lv.download_addr);
  return out;
}

const PLAY_RATIOS = new Set(['1080p', '720p', '540p', '480p', '360p']);
export async function resolveVideoCdn(videoId, ratio = '1080p') {
  const vid = String(videoId || '').trim();
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(vid)) {
    throw new DouyinError('视频参数不正确', 'BAD_INPUT', 400);
  }
  if (!PLAY_RATIOS.has(ratio)) {
    throw new DouyinError('画质参数不正确', 'BAD_INPUT', 400);
  }
  const target = `https://www.iesdouyin.com/aweme/v1/play/?video_id=${encodeURIComponent(vid)}&ratio=${ratio}&line=0`;
  const res = await fetch(target, {
    redirect: 'manual',
    headers: { 'user-agent': DEVICE.ua, referer: `${WWW}/` },
    signal: timeoutSignal(10000),
  });
  const location = res.headers.get('location');
  if (!location) {
    throw new DouyinError('暂时拿不到视频直链，请稍后重试', 'UPSTREAM', 502);
  }
  let final;
  try { final = new URL(location, target); } catch {
    throw new DouyinError('视频直链异常', 'UPSTREAM', 502);
  }
  if (!isDouyinCdnHost(final.hostname)) {
    throw new DouyinError(`视频直链异常(${final.hostname})`, 'UPSTREAM', 502);
  }
  return { url: final.toString(), ratio };
}

export function normalizeAweme(a) {
  if (!a) return null;
  const video = a.video || {};
  const music = a.music || {};
  const isImages = Array.isArray(a.images) && a.images.length > 0 || a.aweme_type === 68;
  const author = a.author || {};
  const stats = a.statistics || {};
  const cover = video.cover || video.origin_cover || {};
  const qualities = isImages ? [] : buildQualities(video);

  return {
    id: String(a.aweme_id || ''),
    type: isImages ? 'images' : 'video',
    desc: a.desc || '',
    create_time: num(a.create_time),
    share_url: a.share_url || `${WWW}/video/${a.aweme_id}`,
    author: {
      sec_uid: author.sec_uid || '',
      uid: String(author.uid || ''),
      nickname: author.nickname || '',
      unique_id: author.unique_id || '',
      avatar: pickUrl(author.avatar_larger) || pickUrl(author.avatar_thumb),
      signature: author.signature || '',
    },
    stats: {
      digg: num(stats.digg_count),
      comment: num(stats.comment_count),
      collect: num(stats.collect_count),
      share: num(stats.share_count),
      play: num(stats.play_count),
    },
    cover: {
      url: pickUrl(cover),
      width: num(cover.width),
      height: num(cover.height),
    },
    dynamic_cover: pickUrl(video.dynamic_cover),
    duration: num(video.duration),
    music: {
      title: music.title || music.music_name || '',
      author: music.author || music.owner_nickname || '',
      url: pickUrl(music.play_url),
      cover: pickUrl(music.cover_large) || pickUrl(music.cover_medium),
    },
    video: {
      video_id: video.play_addr?.uri || '',
      width: num(video.width),
      height: num(video.height),
      ratio: video.ratio || '',
      qualities,
      default_url: pickUrl(video.play_addr),
    },
    images: (a.images || []).map((img) => {
      // Live Photo / 动态图：静态封面在 img.url_list，动态部分在 img.video。
      // 注意：play_addr.url_list 里的 zjcdn 直链签名只有约 1 小时有效期，过期
      // 或缓存后直连返回 403；播放/下载时改用 video_id 走 resolveVideoCdn 现签。
      const lv = img?.video || null;
      const videoId = lv ? (lv.play_addr_h264?.uri || lv.play_addr?.uri || lv.download_addr?.uri || '') : '';
      const videoUrl = lv ? (pickUrl(lv.play_addr_h264) || pickUrl(lv.play_addr) || pickUrl(lv.download_addr)) : '';
      const hasClip = Boolean(videoUrl || videoId);
      return {
        url: pickUrl(img),
        download_url: pickUrl(img.download_url_list),
        width: num(img.width),
        height: num(img.height),
        // video_url / video_id 只在真有动态片段时非空，普通图文两者恒为空。
        video_url: hasClip ? videoUrl : '',
        video_id: hasClip ? String(videoId || '') : '',
        // 明确非 H.265 的档位直链（play_addr_h264 → bit_rate 非 265 档 → 非 265 的 download_addr），
        // 供不支持 HEVC 的浏览器（如安卓 Edge）在 blob 解码失败时换到真 H.264 源。
        video_h264_urls: hasClip ? pickLiveH264Urls(lv) : [],
      };
    }),
  };
}

export function normalizeComment(c) {
  const user = c.user || {};
  const sticker = c.sticker || {};
  const stickerUrl = pickUrl(sticker.static_url) || pickUrl(sticker.animate_url);
  return {
    id: String(c.cid || ''),
    text: c.text || '',
    create_time: num(c.create_time),
    likes: num(c.digg_count),
    reply_total: num(c.reply_comment_total),
    reply_to: String(c.reply_id || ''),
    reply_to_reply: String(c.reply_to_reply_id || ''),
    is_author: !!c.is_author,
    ip_label: c.ip_label || '',
    sticker: stickerUrl ? {
      url: stickerUrl,
      width: num(sticker.width),
      height: num(sticker.height),
    } : null,
    images: (c.image_list || []).map((img) => {
      const origin = img.origin_url || img.crop_url || {};
      return {
        url: pickUrl(origin),
        thumb: pickUrl(img.crop_url) || pickUrl(origin),
        width: num(origin.width),
        height: num(origin.height),
      };
    }).filter((img) => img.url),
    user: {
      uid: String(user.uid || ''),
      sec_uid: user.sec_uid || '',
      nickname: user.nickname || '',
      avatar: pickUrl(user.avatar_thumb),
    },
  };
}

export function normalizeUser(u) {
  if (!u) return null;
  let room = u.room_data;
  if (typeof room === 'string') {
    try { room = JSON.parse(room); } catch { room = null; }
  }
  return {
    sec_uid: u.sec_uid || '',
    uid: String(u.uid || ''),
    nickname: u.nickname || '',
    unique_id: u.unique_id || '',
    short_id: u.short_id || '',
    avatar: pickUrl(u.avatar_larger) || pickUrl(u.avatar_thumb),
    signature: u.signature || '',
    follower_count: num(u.follower_count),
    following_count: num(u.following_count),
    aweme_count: num(u.aweme_count),
    total_favorited: num(u.total_favorited),
    live_status: num(u.live_status),
    room_id: String(room?.id_str || u.room_id || ''),
    web_rid: String(room?.owner?.web_rid || ''),
    room: room || null,
  };
}

function normalizeStreams(streamUrl = {}, webStreamUrl = {}) {
  const hls = { ...(streamUrl.hls_pull_url_map || {}), ...(webStreamUrl.hls_pull_url_map || {}) };
  const flv = { ...(streamUrl.flv_pull_url || {}), ...(webStreamUrl.flv_pull_url || {}) };
  if (webStreamUrl.hls_pull_url) hls.default = webStreamUrl.hls_pull_url;
  const list = [];
  const seen = new Set();
  for (const [quality, url] of Object.entries(hls)) {
    if (!url || seen.has(quality)) continue;
    seen.add(quality);
    list.push({
      quality,
      label: quality === 'FULL_HD1' ? '超清' : quality === 'HD1' ? '高清' : quality === 'SD1' ? '标清' : quality === 'SD2' ? '流畅' : quality,
      hls: url.replace(/^http:\/\//i, 'https://'),
      flv: (flv[quality] || '').replace(/^http:\/\//i, 'https://'),
    });
  }
  for (const [quality, url] of Object.entries(flv)) {
    if (seen.has(quality)) continue;
    seen.add(quality);
    list.push({
      quality,
      label: quality,
      hls: '',
      flv: url.replace(/^http:\/\//i, 'https://'),
    });
  }
  const order = { FULL_HD1: 1, HD1: 2, SD1: 3, SD2: 4 };
  return list.sort((a, b) => (order[a.quality] || 99) - (order[b.quality] || 99));
}

export function normalizeRoom(room, webRid) {
  if (!room) return null;
  const owner = room.owner || {};
  const cover = room.cover || {};
  const view = room.room_view_stats || {};
  const stats = room.stats || {};
  const streams = normalizeStreams(room.stream_url || {}, room.web_stream_url || {});
  return {
    room_id: String(room.id_str || room.id || ''),
    web_rid: String(webRid || ''),
    title: room.title || '',
    status: num(room.status),
    status_str: room.status_str || '',
    is_live: num(room.status) === 2 && streams.length > 0,
    owner: {
      uid: String(owner.id_str || owner.id || ''),
      sec_uid: owner.sec_uid || '',
      nickname: owner.nickname || '',
      avatar: pickUrl(owner.avatar_thumb) || pickUrl(owner.avatar_larger),
    },
    cover: pickUrl(cover),
    online: num(view.display_value),
    online_str: view.display_short || '',
    // Web 端点赞总数在 room.like_count；stats.like_count 常为 0。
    like_count: num(room.like_count) || num(stats.like_count),
    total_user_str: stats.total_user_str || '',
    default_resolution: (room.stream_url || {}).default_resolution || '',
    streams,
  };
}

/* ------------------------------------------------------------------ */
/* Endpoints                                                           */
/* ------------------------------------------------------------------ */

export async function getAweme(id) {
  let json;
  try {
    json = await signedGet('/aweme/v1/web/aweme/detail/', {
      fields: [['aweme_id', String(id)], ['request_source', '600'], ['origin_type', 'video_page']],
      referer: `${WWW}/video/${id}`,
    });
  } catch (err) {
    if (err.upstreamStatus === 5) throw new DouyinError('作品不存在、已删除或暂不可见', 'NOT_FOUND', 404);
    throw err;
  }
  if (!json.aweme_detail) throw new DouyinError('作品不存在、已删除或暂不可见', 'NOT_FOUND', 404);
  return normalizeAweme(json.aweme_detail);
}

export async function getComments(id, cursor = 0, count = 20) {
  const json = await signedGet('/aweme/v1/web/comment/list/', {
    fields: [
      ['aweme_id', String(id)],
      ['cursor', String(cursor)],
      ['count', String(count)],
      ['item_type', '0'],
      ['whale_cut_token', ''],
      ['cut_version', '1'],
      ['rcFT', ''],
    ],
    referer: `${WWW}/video/${id}`,
  });
  return {
    comments: (json.comments || []).map(normalizeComment),
    cursor: num(json.cursor),
    has_more: !!json.has_more,
    total: num(json.total),
  };
}

export async function getReplies(id, commentId, cursor = 0, count = 10) {
  const json = await signedGet('/aweme/v1/web/comment/list/reply/', {
    fields: [
      ['item_id', String(id)],
      ['comment_id', String(commentId)],
      ['whale_cut_token', ''],
      ['cut_version', '1'],
      ['cursor', String(cursor)],
      ['count', String(count)],
      ['item_type', '0'],
    ],
    referer: `${WWW}/video/${id}`,
  });
  return {
    comments: (json.comments || []).map(normalizeComment),
    cursor: num(json.cursor),
    has_more: !!json.has_more,
    total: num(json.total),
  };
}

export async function resolveUser(q) {
  const input = String(q || '').trim().replace(/^@/, '');
  if (!input) throw new DouyinError('请输入抖音号或主页链接', 'BAD_INPUT', 400);
  if (/^MS4wLjABAAAA[A-Za-z0-9_-]+$/.test(input)) return { sec_uid: input, source: 'sec_uid' };

  if (/^https?:\/\//i.test(input)) {
    const parsed = await resolveShare(input);
    if (parsed.type === 'user') return { sec_uid: parsed.sec_uid, source: 'url' };
  }

  const tryLookup = async (param, value) => {
    const url = `https://www.iesdouyin.com/web/api/v2/user/info/?${param}=${encodeURIComponent(value)}`;
    const res = await fetch(url, {
      headers: { 'user-agent': MOBILE_UA, accept: 'application/json' },
      signal: timeoutSignal(15000),
    });
    if (!res.ok) return null;
    const json = await res.json();
    const u = json.user_info;
    if (json.status_code === 0 && u?.sec_uid) return { sec_uid: u.sec_uid, source: 'lookup', user_info: u };
    return null;
  };

  const byUnique = await tryLookup('unique_id', input).catch(() => null);
  if (byUnique) return byUnique;
  if (/^\d+$/.test(input)) {
    const byShort = await tryLookup('short_id', input).catch(() => null);
    if (byShort) return byShort;
  }
  throw new DouyinError('没有找到这个抖音号，请检查后重试，或直接粘贴主页链接', 'USER_NOT_FOUND', 404);
}

export async function getProfile(secUid, { timeout = 20000, retries = 2 } = {}) {
  const json = await signedGet('/aweme/v1/web/user/profile/other/', {
    timeout,
    retries,
    fields: [
      ['source', 'channel_pc_web'],
      ['sec_user_id', secUid],
      ['personal_center_strategy', '1'],
      ['profile_other_record_enable', '1'],
      ['land_to', '1'],
      ['publish_video_strategy_type', '2'],
    ],
    referer: `${WWW}/user/${secUid}`,
  });
  if (!json.user) throw new DouyinError('用户不存在或暂不可见', 'USER_NOT_FOUND', 404);
  return normalizeUser(json.user);
}

export async function getUserPosts(secUid, cursor = 0, count = 18) {
  const json = await signedGet('/aweme/v1/web/aweme/post/', {
    fields: [
      ['sec_user_id', secUid],
      ['max_cursor', String(cursor)],
      ['locate_query', 'false'],
      ['show_live_replay_strategy', '1'],
      ['need_time_list', '1'],
      ['time_list_query', '0'],
      ['whale_cut_token', ''],
      ['cut_version', '1'],
      ['count', String(count)],
      ['publish_video_strategy_type', '2'],
      ['from_user_page', '1'],
    ],
    referer: `${WWW}/user/${secUid}`,
  });
  return {
    posts: (json.aweme_list || []).map(normalizeAweme).filter(Boolean),
    cursor: num(json.max_cursor),
    has_more: !!json.has_more,
  };
}

export async function getLiveRoom(webRid) {
  const id = String(webRid || '').replace(/\D/g, '');
  if (!/^\d{5,}$/.test(id)) throw new DouyinError('直播间 ID 不正确', 'BAD_INPUT', 400);
  let json;
  try {
    json = await signedGet('/webcast/room/web/enter/', {
      base: LIVE,
      live: true,
      referer: `${LIVE}/${id}`,
      fields: [
        ['aid', '6383'], ['app_name', 'douyin_web'], ['live_id', '1'],
        ['device_platform', 'web'], ['language', 'zh-CN'], ['enter_from', 'page_refresh'],
        ['cookie_enabled', 'true'], ['screen_width', '1920'], ['screen_height', '1080'],
        ['browser_language', 'zh-CN'], ['browser_platform', 'Win32'],
        ['browser_name', 'Chrome'], ['browser_version', '150.0.0.0'],
        ['os_name', 'Windows'], ['os_version', '10'], ['web_rid', id],
        ['room_id_str', ''], ['enter_source', ''], ['is_need_double_stream', 'false'],
        ['insert_task_id', ''], ['live_reason', ''],
      ],
    });
  } catch (err) {
    if (err.upstreamStatus === 4001038) throw new DouyinError('直播间不存在或已下播', 'LIVE_NOT_FOUND', 404);
    throw err;
  }
  const rooms = json?.data?.data;
  if (!Array.isArray(rooms) || !rooms.length) {
    throw new DouyinError('直播间不存在或已下播', 'LIVE_NOT_FOUND', 404);
  }
  const room = rooms[0];
  room.web_stream_url = json?.data?.web_stream_url || {};
  return normalizeRoom(room, id);
}

/** Raw live message fetch — keeps the binary body for the protobuf decoder. */
export async function fetchLiveMessages(room, cursor = '', internalExt = '') {
  const roomId = String(room.room_id || '');
  const webRid = String(room.web_rid || '');
  let lastError;
  for (let attempt = 0; attempt < Math.min(3, seedState.length); attempt++) {
    const seed = nextSeed();
    try {
      const fields = [
        ['resp_content_type', 'protobuf'], ['did_rule', '3'], ['device_id', ''],
        ['app_name', 'douyin_web'], ['endpoint', 'live_pc'], ['support_wrds', '1'],
        ['user_unique_id', seed.webid], ['identity', 'audience'],
        ['need_persist_msg_count', '15'], ['insert_task_id', ''], ['live_reason', ''],
        ['room_id', roomId], ['version_code', '180800'], ['last_rtt', '0'],
        ['live_id', '1'], ['aid', '6383'], ['fetch_rule', '1'],
        ['cursor', cursor], ['internal_ext', internalExt], ['device_platform', 'web'],
        ['cookie_enabled', 'true'], ['screen_width', '1920'], ['screen_height', '1080'],
        ['browser_language', 'zh-CN'], ['browser_platform', 'Win32'],
        ['browser_name', 'Mozilla'], ['browser_version', DEVICE.ua.replace('Mozilla/', '')],
        ['browser_online', 'true'], ['tz_name', 'Asia/Shanghai'], ['msToken', randomToken()],
      ];
      const signer = new Abogus({
        host: 'live.douyin.com',
        ua: DEVICE.ua,
        geo: Abogus.geoFromDevice(DEVICE),
        platform: 'Win32',
      });
      const abogus = signer.signPairs(fields, null);
      fields.push(['a_bogus', abogus]);
      const url = `${LIVE}/webcast/im/fetch/?${fields.map(([k, v]) => `${k}=${encodeStrict(v)}`).join('&')}`;
      const res = await fetch(url, {
        headers: baseHeaders(seed, `${LIVE}/${webRid}`, true),
        signal: timeoutSignal(20000),
      });
      const buf = await res.arrayBuffer();
      if (res.ok && buf.byteLength) {
        markSeed(seed, true);
        return buf;
      }
      throw new DouyinError('弹幕接口返回空数据', 'EMPTY_RESPONSE', 502);
    } catch (err) {
      markSeed(seed, false);
      lastError = err;
    }
  }
  throw lastError instanceof DouyinError ? lastError : new DouyinError('弹幕连接失败', 'LIVE_IM_FAIL', 502);
}

/* ------------------------------------------------------------------ */
/* 热榜（热门话题）                                                     */
/* ------------------------------------------------------------------ */

const HOT_FIELDS = [
  ['device_platform', 'webapp'],
  ['aid', '6383'],
  ['channel', 'channel_pc_web'],
  ['detail_list', '1'],
];

/** 老版 billboard 接口：只有 word + hot_value，作为主源的兜底。 */
async function hotSearchFallback() {
  const res = await fetch('https://www.iesdouyin.com/web/api/v2/hotsearch/billboard/word/', {
    headers: {
      accept: 'application/json, text/plain, */*',
      'accept-language': 'zh-CN,zh;q=0.9',
      'user-agent': DEVICE.ua,
      referer: `${WWW}/`,
    },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new DouyinError(`热榜兜底接口 HTTP ${res.status}`, 'UPSTREAM_HTTP', 502);
  const json = await res.json();
  return Array.isArray(json?.word_list) ? json.word_list : [];
}

/**
 * 抖音热榜。主源走站点统一的签名通道（abogus + secsdk），
 * 主源空/失败时切老版 billboard 接口，两路都空才报错。
 */
export async function getHotSearch({ limit = 50, timeout = 9000 } = {}) {
  let list = [];
  let activeTime = 0;
  let primaryError = null;

  try {
    const json = await signedGet('/aweme/v1/web/hot/search/list/', {
      fields: HOT_FIELDS,
      referer: `${WWW}/hot`,
      timeout,
      retries: 1,
    });
    list = json?.data?.word_list || json?.word_list || [];
    activeTime = num(json?.data?.active_time ?? json?.active_time);
  } catch (err) {
    primaryError = err;
  }

  if (!list.length) {
    try {
      list = await hotSearchFallback();
    } catch (err) {
      throw primaryError instanceof DouyinError ? primaryError : err;
    }
  }
  if (!list.length) throw new DouyinError('热榜暂时取不到，稍后再试', 'HOT_UNAVAILABLE', 502);

  const data = normalizeHotList('douyin', list, { activeTime, limit });
  data.fetched_at = Math.floor(Date.now() / 1000);
  if (!data.updated_at) {
    // 兜底源没有 active_time，用条目里最新的事件时间，避免前端显示 1970。
    data.updated_at = list.reduce((max, item) => Math.max(max, num(item?.event_time)), 0);
  }
  return data;
}

/* ------------------------------------------------------------------ */
/* 热榜话题 → 代表作品                                                  */
/* ------------------------------------------------------------------ */

/**
 * 抖音只把「话题 → 代表作品」做在 /hot/{sentence_id} 的服务端渲染里：
 * 公开接口（hot/search/detail、billboard/aweme）对游客全返回空列表或 404，
 * 而这个页面在同一份 HTML 里塞了一条 /video/<id>，正是原站点开后的那条作品。
 * 带一对有效的 __ac_nonce / __ac_signature 才会给完整 SSR（约 900 KB），
 * 否则只回 72 KB 的空壳。凭证过期时页面会退回空壳，这里按「没有作品」处理，
 * 由调用方降级到跳原站，不会把过期凭证当成业务错误抛出去。
 */
export const HOT_PAGE_SHELL_BYTES = 100_000;

/** 从 /hot 页面 HTML 里取第一条作品 id；扫 indexOf 比正则省 CPU。 */
export function pickTopicVideoId(html) {
  const text = String(html || '');
  let at = text.indexOf('/video/');
  while (at !== -1) {
    const tail = text.slice(at + 7, at + 27);
    const m = /^(\d{15,20})/.exec(tail);
    if (m) return m[1];
    at = text.indexOf('/video/', at + 7);
  }
  return '';
}

export async function getHotTopicVideo(sentenceId, { cookie = '', timeout = 12000 } = {}) {
  const sid = String(sentenceId || '').trim();
  if (!/^\d{6,20}$/.test(sid)) throw new DouyinError('热点参数不正确', 'BAD_INPUT', 400);
  const res = await fetch(`${WWW}/hot/${sid}`, {
    headers: {
      'user-agent': DEVICE.ua,
      accept: 'text/html,application/xhtml+xml',
      'accept-language': 'zh-CN,zh;q=0.9',
      referer: `${WWW}/hot`,
      ...(cookie ? { cookie } : {}),
    },
    signal: AbortSignal.timeout(timeout),
    redirect: 'follow',
  });
  if (!res.ok) throw new DouyinError(`抖音热点页 HTTP ${res.status}`, 'UPSTREAM_HTTP', 502);
  const html = await res.text();
  const awemeId = pickTopicVideoId(html);
  if (!awemeId) {
    const expired = html.length < HOT_PAGE_SHELL_BYTES;
    throw new DouyinError(
      expired ? '热点页凭证已过期，暂时定位不到作品' : '这条热榜还没有关联作品',
      expired ? 'HOT_AC_EXPIRED' : 'HOT_TOPIC_EMPTY',
      404,
    );
  }
  return { sentence_id: sid, aweme_id: awemeId, url: `${WWW}/video/${awemeId}` };
}
