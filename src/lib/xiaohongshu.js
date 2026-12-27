import { DouyinError, timeoutSignal } from './douyin.js';
import {
  BROWSER_UA, MOBILE_UA, num, toHttps, extractHttpUrls, hostMatches, followRedirects, emptyMusic,
} from './parse-utils.js';

const XHS_HOSTS = ['xiaohongshu.com', 'xhslink.com', 'xhs.com'];
const NOTE_ID_RE = /^[0-9a-z]{24}$/i;
const NOTE_PATH_RE = /\/(?:explore|discovery\/item|item|note)\/([0-9a-z]{24})/i;

export const isXiaohongshuHost = (host) => hostMatches(host, XHS_HOSTS);

export function extractXiaohongshuUrl(text) {
  return extractHttpUrls(text).find((u) => {
    try {
      const h = new URL(u).hostname;
      return isXiaohongshuHost(h) || h === 'xhs.com' || h.endsWith('.xhs.com');
    } catch { return false; }
  }) || '';
}

export function parseXiaohongshuUrl(raw) {
  let url;
  try { url = new URL(String(raw || '').replace(/xhs\.com/gi, 'xhslink.com')); } catch { return null; }
  if (!isXiaohongshuHost(url.hostname)) return null;
  const m = url.pathname.match(NOTE_PATH_RE);
  if (!m) return null;
  return { platform: 'xiaohongshu', type: 'video', id: m[1].toLowerCase(), url: url.toString() };
}

export async function resolveXiaohongshu(text) {
  const input = String(text || '').trim();
  if (!input) throw new DouyinError('请粘贴小红书分享口令或链接', 'BAD_INPUT', 400);
  if (input.length > 2000) throw new DouyinError('内容过长，请只粘贴分享口令或链接', 'BAD_INPUT', 400);

  if (NOTE_ID_RE.test(input)) {
    return { platform: 'xiaohongshu', type: 'video', id: input.toLowerCase(), url: `https://www.xiaohongshu.com/explore/${input.toLowerCase()}` };
  }

  const url = (parseXiaohongshuUrl(input)?.url) || extractXiaohongshuUrl(input);
  if (!url) throw new DouyinError('没有找到小红书链接，请检查是否复制完整', 'BAD_INPUT', 400);
  const normalized = url.replace(/xhs\.com/gi, 'xhslink.com');

  const direct = parseXiaohongshuUrl(normalized);
  if (direct) return direct;

  let cookie = '';
  try {
    const home = await fetch('https://www.xiaohongshu.com/explore', {
      headers: { 'user-agent': BROWSER_UA, Accept: 'text/html' },
      signal: timeoutSignal(6000),
    });
    const sc = typeof home.headers.getSetCookie === 'function' ? home.headers.getSetCookie() : [];
    cookie = sc.map((s) => s.split(';')[0]).join('; ');
    await home.body?.cancel().catch(() => {});
  } catch { /* ignore */ }

  const finalUrl = await followRedirects(normalized, {
    domains: [...XHS_HOSTS, 'rednote.com'],
    headers: { Referer: 'https://www.xiaohongshu.com/', ...(cookie ? { Cookie: cookie } : {}) },
    maxHops: 6,
    stopOnLogin: true,
  });
  const resolved = parseXiaohongshuUrl(finalUrl);
  if (resolved) return resolved;
  throw new DouyinError('小红书链接未能解析出笔记地址，可能被要求登录或已失效', 'XHS_LOGIN_REQUIRED', 502);
}

/* ------------------------------------------------------------------ */
/* Detail                                                              */
/* ------------------------------------------------------------------ */

function extractInitialState(html) {
  const marker = 'window.__INITIAL_STATE__';
  const idx = html.indexOf(marker);
  if (idx < 0) return null;
  const start = html.indexOf('{', idx);
  if (start < 0) return null;
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < html.length; i++) {
    const ch = html[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) {
        const slice = html.slice(start, i + 1);
        const cleaned = slice
          .replace(/new Set\(\s*(\[[\s\S]*?\])\s*\)/g, '$1')
          .replace(/:undefined([,}\]])/g, ':null$1')
          .replace(/,\s*([}\]])/g, '$1');
        try { return JSON.parse(cleaned); } catch { return null; }
      }
    }
  }
  return null;
}

function findNote(st, noteId) {
  const ndm = st?.note?.noteDetailMap || {};
  if (ndm[noteId]?.note) return ndm[noteId].note;
  for (const v of Object.values(ndm)) if (v?.note?.noteId || v?.note) return v.note;
  return st?.noteData?.data?.noteData || st?.note?.note || null;
}

function processImageUrl(img) {
  const info = Array.isArray(img?.infoList) ? img.infoList : [];
  const dft = info.find((i) => i?.imageScene === 'WB_DFT')?.url;
  const raw = dft || img?.urlDefault || img?.url || img?.urlPre || '';
  const m = raw.match(/(notes_pre_post|spectrum|notes_uhdr)\/([a-zA-Z0-9]+)/);
  if (m) return `https://sns-img-hw.xhscdn.com/${m[1]}/${m[2]}?imageView2/2/w/0/format/jpg`;
  return toHttps(raw);
}

async function fetchNoteHtml(pageUrl, cookie, ua) {
  try {
    const res = await fetch(pageUrl, {
      redirect: 'manual',
      headers: {
        'user-agent': ua,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
        'accept-language': 'zh-CN,zh;q=0.9',
        Referer: 'https://www.xiaohongshu.com/explore',
        ...(cookie ? { Cookie: cookie } : {}),
      },
      signal: timeoutSignal(10000),
    });
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location') || '';
      if (/login|rednote/i.test(loc)) return { loginWall: true };
      return { loginWall: false };
    }
    if (res.status === 461 || res.status === 403 || res.status === 412) return { loginWall: true };
    if (!res.ok) return { loginWall: false };
    const html = await res.text();
    if (/login\/redirect|扫码登录|登录后查看|rednote\.com\/(?:website-)?login|<title>登录 - rednote/i.test(html) && !/"noteId"\s*:\s*"[0-9a-f]{24}"/.test(html)) return { loginWall: true };
    return { loginWall: false, html };
  } catch {
    return { loginWall: false };
  }
}

export async function getXiaohongshuNote(input) {
  let pageUrl = '';
  let noteId = '';
  let cookie = '';

  const raw = String(input?.url || input || '').trim();
  if (raw.startsWith('http')) {
    const p = parseXiaohongshuUrl(raw);
    if (!p) throw new DouyinError('小红书笔记链接不正确', 'BAD_INPUT', 400);
    noteId = p.id;
    pageUrl = p.url;
  } else if (NOTE_ID_RE.test(raw)) {
    noteId = raw.toLowerCase();
    pageUrl = `https://www.xiaohongshu.com/explore/${noteId}?xsec_source=pc_feed`;
  } else {
    const r = await resolveXiaohongshu(raw);
    noteId = r.id;
    pageUrl = r.url;
  }

  try {
    const home = await fetch('https://www.xiaohongshu.com/explore', {
      headers: { 'user-agent': BROWSER_UA, Accept: 'text/html' },
      signal: timeoutSignal(6000),
    });
    const sc = typeof home.headers.getSetCookie === 'function' ? home.headers.getSetCookie() : [];
    cookie = sc.map((s) => s.split(';')[0]).join('; ');
    await home.body?.cancel().catch(() => {});
  } catch { /* ignore */ }

  let note = null;
  let hitLogin = false;
  const attempts = [
    { url: pageUrl, ua: BROWSER_UA },
    { url: pageUrl, ua: MOBILE_UA },
    ...(pageUrl.includes('xsec_token') ? [] : [{ url: `https://www.xiaohongshu.com/explore/${noteId}?xsec_source=pc_feed`, ua: BROWSER_UA }]),
  ];
  for (const at of attempts) {
    const r = await fetchNoteHtml(at.url, cookie, at.ua);
    if (r.loginWall) { hitLogin = true; continue; }
    if (!r.html) continue;
    const st = extractInitialState(r.html);
    note = findNote(st, noteId);
    if (note) break;
  }

  if (!note) {
    throw new DouyinError(
      hitLogin
        ? '小红书要求登录或当前节点被分流到国际版 rednote.com 强制登录，请复制 App 内带 xsec_token 的完整分享链接，并在国内节点部署使用'
        : '小红书笔记解析失败，笔记可能已删除、设为私密或缺少有效的 xsec_token',
      'XHS_LOGIN_REQUIRED',
      502,
    );
  }

  const images = (Array.isArray(note.imageList) ? note.imageList : []).map((img) => {
    const u = processImageUrl(img);
    return {
      url: u,
      download_url: u,
      width: num(img?.width) || 0,
      height: num(img?.height) || 0,
    };
  }).filter((x) => x.url);

  const user = note.user || {};
  const inter = note.interactInfo || {};
  const tagList = Array.isArray(note.tagList) ? note.tagList.map((t) => t?.name).filter(Boolean) : [];
  const desc = [note.title, note.desc, tagList.length ? tagList.map((t) => `#${t}`).join(' ') : ''].filter(Boolean).join('\n');

  const isVideo = note.type === 'video' && note.video;
  const common = {
    platform: 'xiaohongshu',
    id: note.noteId || noteId,
    desc,
    create_time: note.time ? Math.floor(num(note.time) / 1000) : 0,
    share_url: pageUrl,
    author: {
      sec_uid: user.userId || '',
      uid: user.userId || '',
      nickname: user.nickname || user.nickName || '',
      unique_id: user.redId || '',
      eid: user.redId || '',
      avatar: toHttps(user.avatar || user.images),
      signature: '',
    },
    stats: {
      digg: num(String(inter.likedCount || '0').replace(/[^\d]/g, '')),
      comment: num(String(inter.commentCount || '0').replace(/[^\d]/g, '')),
      collect: num(String(inter.collectedCount || '0').replace(/[^\d]/g, '')),
      share: num(String(inter.shareCount || '0').replace(/[^\d]/g, '')),
      play: 0,
    },
    cover: {
      url: toHttps(note.imageList?.[0]?.urlPre || note.imageList?.[0]?.urlDefault || images[0]?.url || ''),
      width: num(note.imageList?.[0]?.width) || 0,
      height: num(note.imageList?.[0]?.height) || 0,
    },
    music: emptyMusic(),
    images: [],
  };

  if (isVideo) {
    const streams = Array.isArray(note.video?.media?.stream?.h264) ? note.video.media.stream.h264 : [];
    const sorted = streams.filter((s) => s?.masterUrl).sort((a, b) => (num(b.avgBitrate || b.videoBitrate) - num(a.avgBitrate || a.videoBitrate)));
    const qualities = sorted.map((s, i) => ({
      quality: String(s.quality || i),
      label: s.quality ? `${s.quality}${/p$/i.test(String(s.quality)) ? '' : 'P'}` : `${s.width || 1080}P`,
      url: toHttps(s.masterUrl),
      video_id: '',
      resolution: num(s.height || s.width) || 1080,
      codec: 'H.264',
      bitrate: num(s.avgBitrate || s.videoBitrate) || 0,
      watermark: false,
    }));
    if (!qualities.length && note.video?.consumer?.originVideoKey) {
      qualities.push({
        quality: 'hd',
        label: '高清原片',
        url: `https://sns-video-bd.xhscdn.com/${note.video.consumer.originVideoKey}`,
        video_id: '',
        resolution: 1080,
        codec: 'H.264',
        bitrate: 0,
        watermark: false,
      });
    }
    if (!qualities.length) {
      throw new DouyinError('小红书视频播放地址获取失败，请稍后重试', 'UPSTREAM', 502);
    }
    let dur = num(note.video?.duration || note.video?.media?.video?.duration);
    if (dur > 10000) dur = dur / 1000;
    const w = num(sorted[0]?.width) || num(note.imageList?.[0]?.width) || 1080;
    const h = num(sorted[0]?.height) || num(note.imageList?.[0]?.height) || 1920;
    return {
      ...common,
      type: 'video',
      duration: dur * 1000,
      video: {
        video_id: '',
        width: w,
        height: h,
        ratio: w && h ? `${w}:${h}` : '',
        qualities,
        default_url: qualities[0].url,
      },
    };
  }

  if (!images.length) throw new DouyinError('未获取到小红书笔记图片，请稍后重试', 'UPSTREAM', 502);
  return { ...common, type: 'images', duration: 0, video: null, images };
}
