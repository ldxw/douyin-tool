import { DouyinError, timeoutSignal } from './douyin.js';
import {
  BROWSER_UA, num, toHttps, extractHttpUrls, hostMatches, followRedirects, decodeHtmlEntities, emptyMusic,
} from './parse-utils.js';

const XIGUA_HOSTS = ['ixigua.com', 'toutiao.com', 'ixiguavideo.com', 'toutiaoapi.com'];
const ID_RES = [
  /ixigua\.com\/(?:video\/)?(\d{16,20})/,
  /toutiao\.com\/(?:video|article|group)\/(\d{16,20})/,
  /[?&](?:group_id|item_id|groupId)=(\d{16,20})/,
  /\/(?:i)?(\d{18,20})(?:\/|\?|$)/,
];

export const isXiguaHost = (host) => hostMatches(host, XIGUA_HOSTS);

export function extractXiguaUrl(text) {
  return extractHttpUrls(text).find((u) => {
    try { return isXiguaHost(new URL(u).hostname); } catch { return false; }
  }) || '';
}

export function extractXiguaId(url) {
  for (const re of ID_RES) {
    const m = String(url || '').match(re);
    if (m) return m[1];
  }
  return '';
}

export function parseXiguaUrl(raw) {
  try {
    const u = new URL(raw);
    if (!isXiguaHost(u.hostname)) return null;
    const id = extractXiguaId(u.toString());
    if (!id) return null;
    return { platform: 'xigua', type: 'video', id, url: u.toString() };
  } catch { return null; }
}

export async function resolveXigua(text) {
  const input = String(text || '').trim();
  if (!input) throw new DouyinError('请粘贴西瓜视频或今日头条分享口令/链接', 'BAD_INPUT', 400);
  if (input.length > 2000) throw new DouyinError('内容过长，请只粘贴分享口令或链接', 'BAD_INPUT', 400);

  if (/^\d{16,20}$/.test(input)) {
    return { platform: 'xigua', type: 'video', id: input, url: `https://www.ixigua.com/${input}` };
  }

  const url = extractXiguaUrl(input);
  if (!url) throw new DouyinError('没有找到西瓜/头条链接，请检查是否复制完整', 'BAD_INPUT', 400);

  const direct = parseXiguaUrl(url);
  if (direct) return direct;

  const webid = randomWebid();
  const finalUrl = await followRedirects(url, {
    domains: [...XIGUA_HOSTS, 'snssdk.com', 'zlinkurl.cn'],
    headers: { Cookie: `tt_webid=${webid}; tt_webid_v2=${webid}` },
    maxHops: 6,
  });
  const resolved = parseXiguaUrl(finalUrl) || (extractXiguaId(finalUrl) ? { platform: 'xigua', type: 'video', id: extractXiguaId(finalUrl), url: finalUrl } : null);
  if (resolved) return resolved;
  throw new DouyinError('未能从链接中提取西瓜/头条作品 ID，请复制完整视频链接重试', 'UNSUPPORTED_URL', 400);
}

const randomWebid = () => {
  const arr = new Uint8Array(9);
  crypto.getRandomValues(arr);
  let s = '7';
  for (const b of arr) s += String(b % 10);
  return s + String(arr[0]).padStart(3, '0').slice(0, 3) + '9'.repeat(18 - (10 + 3));
};

function normalizeQ(v) {
  const s = String(v || '').toLowerCase();
  if (s.includes('1080')) return { label: '1080P', h: 1080 };
  if (s.includes('720')) return { label: '720P', h: 720 };
  if (s.includes('480')) return { label: '480P', h: 480 };
  if (s.includes('360')) return { label: '360P', h: 360 };
  return { label: s ? s.toUpperCase() : '高清', h: 720 };
}

function qualitiesFromVideoList(vl) {
  const list = Array.isArray(vl) ? vl : Object.values(vl || {});
  const out = [];
  const seen = new Set();
  for (const item of list) {
    const rawUrl = item?.main_url || item?.mainUrl || item?.url || '';
    const url = rawUrl.startsWith('http') ? toHttps(rawUrl) : (rawUrl ? `https:${rawUrl.startsWith('//') ? '' : '//'}${rawUrl.replace(/^https?:/i, '')}` : '');
    if (!url || seen.has(url)) continue;
    seen.add(url);
    const q = normalizeQ(item.quality || item.definition || item.vheight || '');
    out.push({
      quality: q.label,
      label: q.label,
      url,
      video_id: '',
      resolution: num(item.vheight) || q.h,
      codec: 'H.264',
      bitrate: num(item.bitrate) || 0,
      watermark: false,
      _size: num(item.size) || num(item.vwidth) * num(item.vheight) || 0,
    });
  }
  out.sort((a, b) => b.resolution - a.resolution || b._size - a._size);
  return out.map(({ _size, ...q }) => q);
}

function buildResult(base, qualities, w, h, durMs) {
  const width = w || 1280;
  const height = h || qualities[0]?.resolution || 720;
  return {
    ...base,
    type: 'video',
    duration: durMs || 0,
    video: {
      video_id: '',
      width,
      height,
      ratio: width && height ? `${width}:${height}` : '',
      qualities,
      default_url: qualities[0].url,
    },
  };
}

async function fetchText(url, headers = {}, timeout = 10000) {
  try {
    const res = await fetch(url, {
      headers: { 'user-agent': BROWSER_UA, 'accept-language': 'zh-CN,zh;q=0.9', ...headers },
      signal: timeoutSignal(timeout),
    });
    if (!res.ok) { await res.body?.cancel().catch(() => {}); return ''; }
    return await res.text();
  } catch {
    return '';
  }
}

function fromRenderHtml(html, id) {
  const m = html.match(/<script id="RENDER_DATA" type="application\/json">([\s\S]*?)<\/script>/);
  if (!m) return null;
  let data;
  try { data = JSON.parse(decodeURIComponent(m[1])); } catch { return null; }
  const d = data?.data || data || {};
  const iv = d.initialVideo || d.videoInfo || d.video || {};
  const vl = iv.videoPlayInfo?.video_list || iv.videoPlayInfo?.videoList || iv.video_list;
  const qualities = qualitiesFromVideoList(vl);
  if (!qualities.length) return null;
  const cell = iv.itemCell || {};
  const user = cell.userInfo || {};
  const cover = toHttps(iv.coverUrl || iv.cover_url || cell.coverUrl);
  const durationMs = Math.round(num(iv.duration || iv.videoPlayInfo?.duration) * (num(iv.duration) > 10000 ? 1 : 1000));
  return buildResult({
    platform: 'xigua',
    id: String(d.itemId || iv.itemId || iv.groupId || id),
    desc: iv.title || iv.description || cell.title || '',
    create_time: num(iv.publishTime || iv.createTime) ? Math.floor(num(iv.publishTime || iv.createTime) / (num(iv.publishTime || iv.createTime) > 1e12 ? 1000 : 1)) : 0,
    share_url: `https://www.ixigua.com/${id}`,
    author: {
      sec_uid: String(user.userID || user.userId || ''),
      uid: String(user.userID || user.userId || ''),
      nickname: user.name || iv.author || '',
      unique_id: '',
      eid: '',
      avatar: toHttps(user.avatarURL || user.avatar),
      signature: user.description || '',
    },
    stats: {
      digg: num(cell.diggCount || cell.likeCount),
      comment: num(cell.commentCount),
      collect: num(cell.collectCount),
      share: num(cell.shareCount),
      play: num(cell.playCount || cell.playTimes),
    },
    cover: { url: cover, width: num(iv.vwidth) || 1280, height: num(iv.vheight) || 720 },
    duration: 0,
    music: emptyMusic(cell.videoAbility?.music?.name ? { title: cell.videoAbility.music.name, url: toHttps(cell.videoAbility.music.url) } : {}),
    images: [],
  }, qualities, num(iv.vwidth), num(iv.vheight), durationMs);
}

const QUALITY_ORDER = ['4k', '2k', '1080p', '720p', '540p', '480p', '360p'];
function qualityRankFromDefinition(def, height) {
  const s = String(def || '').toLowerCase();
  const i = QUALITY_ORDER.indexOf(s);
  if (i >= 0) return i;
  const h = num(height);
  if (h >= 2000) return 1;
  if (h >= 1080) return 2;
  if (h >= 720) return 3;
  if (h >= 480) return 5;
  if (h > 0) return 6;
  return 9;
}

// play_auth_token_v2 is base64({"GetPlayInfoToken": "<presigned VOD GetPlayInfo query>"}).
// No account or signature computation is needed: the token itself is a pre-signed VOD request.
async function qualitiesFromPlayToken(token, referer) {
  if (!token || typeof token !== 'string') return { qualities: [], width: 0, height: 0, cover: '' };
  try {
    const b64 = token.replace(/-/g, '+').replace(/_/g, '/');
    const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
    const bytes = Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
    const obj = JSON.parse(new TextDecoder().decode(bytes));
    const qs = obj?.GetPlayInfoToken;
    if (typeof qs !== 'string' || !qs.includes('Action=GetPlayInfo')) return { qualities: [], width: 0, height: 0, cover: '' };
    const text = await fetchText(`https://vod.bytedanceapi.com/?${qs}`, { Referer: referer }, 10000);
    if (!text) return { qualities: [], width: 0, height: 0, cover: '' };
    const j = JSON.parse(text);
    const data = j?.Result?.Data || j?.Data || {};
    const list = Array.isArray(data.PlayInfoList) ? data.PlayInfoList : [];
    const out = [];
    const seen = new Set();
    for (const item of list) {
      const rawUrl = item?.MainPlayUrl || item?.BackupPlayUrl || '';
      const url = rawUrl ? toHttps(rawUrl) : '';
      if (!url || seen.has(url) || String(item.Format || 'mp4').toLowerCase() !== 'mp4') continue;
      seen.add(url);
      const h = num(item.Height) || 720;
      const w = num(item.Width) || Math.round(h * 16 / 9);
      const def = String(item.Definition || '').toLowerCase() || `${h}p`;
      out.push({
        quality: def,
        label: def.toUpperCase(),
        url,
        video_id: String(data.VideoID || ''),
        resolution: h,
        codec: String(item.Codec || 'H.264').toUpperCase(),
        bitrate: num(item.Bitrate),
        watermark: false,
        _w: w,
        _h: h,
      });
    }
    out.sort((a, b) => qualityRankFromDefinition(a.quality, a._h) - qualityRankFromDefinition(b.quality, b._h));
    const first = out[0];
    return {
      qualities: out.map(({ _w, _h, ...q }) => q),
      width: num(first?._w) || 0,
      height: num(first?.resolution) || 0,
      cover: toHttps(data.CoverUrl || ''),
    };
  } catch {
    return { qualities: [], width: 0, height: 0, cover: '' };
  }
}

async function fromMInfo(id, webid) {
  const text = await fetchText(`https://m.toutiao.com/i${id}/info/`, {
    Referer: `https://www.ixigua.com/${id}`,
    Cookie: `tt_webid=${webid}; tt_webid_v2=${webid}`
  });
  if (!text) return null;
  let j;
  try { j = JSON.parse(text); } catch { return null; }
  const d = j?.data;
  if (!d || typeof d !== 'object' || !d.title && !d.video_id && !d.play_auth_token_v2) return null;

  const referer = `https://www.ixigua.com/${id}`;
  let { qualities, width, height, cover: vodCover } = await qualitiesFromPlayToken(d.play_auth_token_v2, referer);

  if (!qualities.length) {
    qualities = qualitiesFromVideoList(d.play_url_list || d.video_play_info?.video_list || d.video_info?.video_list);
  }
  if (!qualities.length) {
    const content = String(d.content || '');
    const srcs = [...content.matchAll(/<(?:video|source)[^>]+src=["']([^"']+)["']/gi)].map((m) => m[1]);
    const urls = [...new Set(srcs.filter(Boolean).map(toHttps))];
    qualities = urls.map((url, i) => ({
      quality: `q${i}`, label: i === 0 ? '高清' : `线路${i + 1}`, url, video_id: String(d.video_id || ''), resolution: 720, codec: 'H.264', bitrate: 0, watermark: false,
    }));
  }

  const images = [];
  const imgs = d.image_list || d.imageList || d.thumb_url_list || [];
  for (const it of (Array.isArray(imgs) ? imgs : [])) {
    const raw = typeof it === 'string' ? it : (it?.url || it?.url_list?.[0]?.url || it?.uri || '');
    if (!raw) continue;
    const url = toHttps(raw.startsWith('http') ? raw : `https://p3-sign.toutiaoimg.com/${raw}`);
    images.push({ url, download_url: url, width: num(it?.width), height: num(it?.height) });
  }

  const mediaUser = d.media_user || {};
  const base = {
    platform: 'xigua',
    id,
    desc: decodeHtmlEntities(d.title || '') + (d.abstract ? `\n${d.abstract}` : ''),
    create_time: num(d.publish_time) || (d.publish_time ? Math.floor(Date.parse(d.publish_time) / 1000) || 0 : 0),
    share_url: `https://www.ixigua.com/${id}`,
    author: {
      sec_uid: String(mediaUser.id || d.creator_uid || d.user_id || ''),
      uid: String(d.creator_uid || mediaUser.id || d.user_id || ''),
      nickname: mediaUser.screen_name || d.source || d.author || '',
      unique_id: '',
      eid: '',
      avatar: toHttps(mediaUser.avatar_url || d.source_avatar || d.avatar_url),
      signature: mediaUser.user_auth_info?.auth_info || '',
    },
    stats: {
      digg: num(d.digg_count),
      comment: num(d.comment_count),
      collect: num(d.repin_count),
      share: num(d.repost_count || d.share_count),
      play: num(d.video_play_count || d.impression_count || d.read_count),
    },
    cover: { url: toHttps(vodCover || d.poster_url || d.cover || images[0]?.url || ''), width: width || 1280, height: height || 720 },
    duration: 0,
    music: emptyMusic(),
    images: [],
  };
  if (qualities.length) {
    const durSec = num(d.video_duration);
    const durationMs = Math.round(durSec > 0 ? (durSec < 100000 ? durSec * 1000 : durSec) : 0);
    return buildResult(base, qualities, width || 1280, height || 720, durationMs);
  }
  if (images.length) return { ...base, type: 'images', video: null, images };
  if (d.group_source === 2 || d.video_id) {
    throw new DouyinError('西瓜/头条视频解析失败，未获取到可播放的流地址（作品可能已下线或设为私密）', 'UPSTREAM_BLOCKED', 502);
  }
  return { emptyTextOnly: true };
}

export async function getXiguaVideo(input) {
  const raw = String(input || '').trim();
  let id = '';
  if (raw.startsWith('http')) {
    id = extractXiguaId(raw);
    if (!id) {
      const r = await resolveXigua(raw);
      id = r.id;
    }
  } else if (/^\d{16,20}$/.test(raw)) {
    id = raw;
  } else {
    const r = await resolveXigua(raw);
    id = r.id;
  }

  const webid = randomWebid();
  const cookie = `tt_webid=${webid}; tt_webid_v2=${webid}`;

  // Primary path: m.toutiao.com/i{id}/info/ returns metadata + pre-signed VOD token
  // without login or JSVM challenge.
  try {
    const mInfo = await fromMInfo(id, webid);
    if (mInfo?.emptyTextOnly) {
      throw new DouyinError('这是一条纯文字头条文章，没有可下载的视频或图片', 'UNSUPPORTED_URL', 400);
    }
    if (mInfo) return mInfo;
  } catch (e) {
    if (e instanceof DouyinError) throw e;
  }

  for (const page of [`https://www.toutiao.com/video/${id}/`, `https://www.ixigua.com/${id}`]) {
    const html = await fetchText(page, { Cookie: cookie, Referer: `https://www.ixigua.com/${id}` });
    const r = fromRenderHtml(html, id);
    if (r) return r;
  }

  // Third fallback: PC detail endpoint.
  const pc = await fetchText(`https://www.toutiao.com/api/pc/detail/?group_id=${id}`, { Cookie: cookie, Referer: `https://www.toutiao.com/video/${id}/` });
  if (pc) {
    try {
      const j = JSON.parse(pc);
      const d = j?.data;
      const content = String(d?.content || '');
      const srcs = [...content.matchAll(/<(?:video|source)[^>]+src=["']([^"']+)["']/gi)].map((m) => m[1]);
      if (srcs.length) {
        const qualities = srcs.map(toHttps).filter(Boolean).map((url, i) => ({
          quality: `q${i}`, label: i === 0 ? '高清' : `线路${i + 1}`, url, video_id: '', resolution: 720, codec: 'H.264', bitrate: 0, watermark: false,
        }));
        const cover = toHttps(d?.thumb_url || d?.cover_url);
        return buildResult({
          platform: 'xigua',
          id,
          desc: decodeHtmlEntities(d.title || ''),
          create_time: num(d.publish_time),
          share_url: `https://www.ixigua.com/${id}`,
          author: {
            sec_uid: '', uid: String(d.source_id || ''), nickname: d.source || '', unique_id: '', eid: '', avatar: toHttps(d.avatar_url), signature: '',
          },
          stats: { digg: 0, comment: num(d.comment_count), collect: 0, share: num(d.share_count), play: num(d.read_count) },
          cover: { url: cover, width: 1280, height: 720 },
          duration: 0,
          music: emptyMusic(),
          images: [],
        }, qualities, 1280, 720, 0);
      }
    } catch { /* ignore */ }
  }

  throw new DouyinError('西瓜/头条视频解析失败，作品可能已失效或平台拒绝游客访问，请稍后重试', 'UPSTREAM_BLOCKED', 502);
}
