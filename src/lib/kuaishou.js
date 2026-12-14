import { DouyinError } from './douyin.js';

/**
 * Kuaishou guest reader.
 *
 * Everything here rides the public share pages (c.kuaishou.com /fw/...), whose
 * HTML carries a full `window.INIT_STATE` payload. That needs no signature and
 * no cookie, which is why this path can run on a Cloudflare Worker.
 *
 * Two constraints shaped the code below:
 *   1. www.kuaishou.com and m.gifshow.com answer 522 from Cloudflare's egress,
 *      so every page request is pinned to c.kuaishou.com and short links are
 *      resolved by reading the 302 Location instead of following it.
 *   2. Guest comment reading works, but only over POST (see fetchCommentsRaw);
 *      feeds past the first screen, search and the danmaku gateway do not,
 *      so those stay out of scope.
 */

const MOBILE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) '
  + 'AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';

const PAGE_HOST = 'https://c.kuaishou.com';
// Headers are load-bearing on these share pages. Measured from a Worker:
//   Accept: text/html,application/xhtml+xml  -> 76KB app-download shell, no data
//   Accept: */* + a visitor `did` cookie     -> 188KB SSR doc (profile + live)
// So we send the generic Accept and a throwaway guest did, and never a
// browser-style Accept-Language-only combination that yields the shell.
const PAGE_HEADERS = {
  'user-agent': MOBILE_UA,
  accept: '*/*',
  'accept-language': 'zh-CN,zh;q=0.9',
};

const guestCookie = () => `did=web_${crypto.randomUUID().replace(/-/g, '')}`;

const KS_HOSTS = /(^|\.)(kuaishou\.com|gifshow\.com|chenzhongtech\.com|kwaicdn\.com|yximgs\.com)$/i;

export const isKuaishouHost = (host) => KS_HOSTS.test(String(host || '').toLowerCase());

const cleanUrl = (s) => s.replace(/[，。,.!?！？)）\]】]+$/g, '');

/** Short share links only carry a token; the target has to come from the 302. */
const isShortShare = (value) => /v\.kuaishou\.com|kuaishou\.com\/f\//i.test(String(value));

const safeId = (value) => String(value || '').trim().replace(/[^A-Za-z0-9_.-]/g, '').slice(0, 64);

export function extractKuaishouUrl(text) {
  const matches = String(text || '').match(/https?:\/\/[^\s<>"']+/gi) || [];
  const cleaned = matches.map(cleanUrl);
  return cleaned.find((u) => {
    try { return isKuaishouHost(new URL(u).hostname); } catch { return false; }
  }) || '';
}

export function parseKuaishouUrl(raw) {
  let url;
  try { url = new URL(raw); } catch { return null; }
  if (!isKuaishouHost(url.hostname)) return null;
  let path = url.pathname;
  try { path = decodeURIComponent(path); } catch { /* keep raw path */ }

  const photo = path.match(/\/(?:fw\/)?photo\/([A-Za-z0-9_-]{5,})/)
    || path.match(/\/short-video\/([A-Za-z0-9_-]{5,})/);
  if (photo) return { platform: 'kuaishou', type: 'video', id: photo[1], url: raw };

  const live = path.match(/\/(?:fw\/)?live\/([A-Za-z0-9_.-]{2,})/);
  if (live) return { platform: 'kuaishou', type: 'live', id: live[1], url: raw };

  const user = path.match(/\/(?:fw\/)?user\/([A-Za-z0-9_.-]{3,})/)
    || path.match(/\/profile\/([A-Za-z0-9_.-]{3,})/);
  if (user) return { platform: 'kuaishou', type: 'user', id: user[1], url: raw };

  return null;
}

// www / v / m.gifshow all answer 522 or a dead page from Cloudflare's egress,
// but they still hand out the same 302. Point the hop at c.kuaishou.com and
// only read the Location header, never the redirected body.
const SHORT_HOST_REWRITE = (raw) => {
  try {
    const u = new URL(raw);
    const host = u.hostname.toLowerCase();
    if (['www.kuaishou.com', 'm.gifshow.com', 'www.gifshow.com', 'm.chenzhongtech.com'].includes(host)) {
      u.hostname = 'c.kuaishou.com';
    }
    return u.toString();
  } catch { return raw; }
};

/**
 * Canonical page URL: photos live at /fw/photo/{id} on c.kuaishou.com, while
 * profile and live pages only carry data when the App share query survives.
 */
export function toKuaishouPage(raw) {
  const parsed = parseKuaishouUrl(raw);
  if (!parsed) return '';
  if (parsed.type === 'video') return `${PAGE_HOST}/fw/photo/${parsed.id}`;
  try {
    const u = new URL(raw);
    const host = u.hostname.toLowerCase();
    if (host !== 'c.kuaishou.com' && host !== 'v.m.chenzhongtech.com') u.hostname = 'c.kuaishou.com';
    return u.toString();
  } catch { return raw; }
}

/**
 * Walk the 302 chain by hand. We stop as soon as a redirect target is already
 * recognisable, because following it would land on a host Cloudflare cannot
 * reach (www.kuaishou.com/short-video/...).
 */
export async function followKuaishou(rawUrl) {
  let current = rawUrl;
  for (let hop = 0; hop < 3; hop++) {
    let parsed;
    try { parsed = new URL(current); } catch { return current; }
    if (!isKuaishouHost(parsed.hostname)) return current;
    let res;
    try {
      res = await fetch(SHORT_HOST_REWRITE(current), {
        method: 'GET',
        redirect: 'manual',
        headers: PAGE_HEADERS,
        signal: AbortSignal.timeout(8000),
      });
    } catch { return current; }
    const location = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && location) {
      try { current = new URL(location, current).toString(); } catch { return current; }
      const page = toKuaishouPage(current);
      if (page) return page;
      continue;
    }
    break;
  }
  return current;
}

export async function resolveKuaishou(text) {
  const input = String(text || '').trim();
  if (!input) throw new DouyinError('请粘贴快手分享口令或链接', 'BAD_INPUT', 400);
  if (input.length > 2000) throw new DouyinError('内容过长，请只粘贴分享口令或链接', 'BAD_INPUT', 400);

  const direct = parseKuaishouUrl(input);
  if (direct && !isShortShare(input)) {
    return { ...direct, url: toKuaishouPage(input) || direct.url };
  }

  const url = extractKuaishouUrl(input);
  if (!url) throw new DouyinError('没有找到快手链接，请检查是否复制完整', 'BAD_INPUT', 400);

  const final = await followKuaishou(url);
  const parsed = parseKuaishouUrl(final);
  if (parsed) return { ...parsed, url: toKuaishouPage(final) || parsed.url };
  throw new DouyinError(`链接已失效或不是快手作品/账号/直播间`, 'UNSUPPORTED_URL', 400);
}

/* ------------------------------------------------------------------ */
/* Page + INIT_STATE                                                   */
/* ------------------------------------------------------------------ */

async function fetchTarget(target) {
  let lastStatus = 0;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(target, {
        headers: { ...PAGE_HEADERS, cookie: guestCookie() },
        redirect: 'follow',
        // Share pages normally answer in 1–3s; a hung socket would otherwise
        // hold the Worker open until the platform kills the request.
        signal: AbortSignal.timeout(12000),
      });
      if (res.ok) return await res.text();
      lastStatus = res.status;
      if (res.status === 404) break;
    } catch { /* retry once, then fall through to the timeout error */ }
  }
  if (lastStatus === 404) throw new DouyinError('内容不存在、已删除或暂不公开', 'NOT_FOUND', 404);
  throw new DouyinError('快手页面打开超时，请稍后重试', 'UPSTREAM_TIMEOUT', 504);
}

/**
 * Profile and live pages only carry data when the request keeps the App share
 * query (shareToken / shareId / timestamp); a bare id returns a shell page.
 * Photo pages are the exception — they render full data for a plain id.
 */
async function pageTarget(input, kind) {
  const text = String(input || '').trim();
  if (!/^https?:\/\//i.test(text)) {
    const id = safeId(text);
    if (!id) throw new DouyinError('请输入快手号、用户 ID 或主页链接', 'BAD_INPUT', 400);
    return `${PAGE_HOST}/fw/${kind}/${id}`;
  }
  const raw = extractKuaishouUrl(text);
  if (!raw) throw new DouyinError('没有找到快手链接，请检查是否复制完整', 'BAD_INPUT', 400);
  const target = isShortShare(raw) ? await followKuaishou(raw) : raw;
  let parsed;
  try { parsed = new URL(target); } catch { throw new DouyinError('链接格式不正确', 'BAD_INPUT', 400); }
  const host = parsed.hostname.toLowerCase();
  if (!isKuaishouHost(host)) throw new DouyinError('只支持快手链接', 'BAD_INPUT', 400);
  const shaped = parseKuaishouUrl(target);
  if (shaped && shaped.type === 'video') return `${PAGE_HOST}/fw/photo/${shaped.id}`;
  // Keep the reachable origin (and its signed query) as-is; rewrite the hosts
  // that answer 522 from Cloudflare.
  if (host === 'c.kuaishou.com' || host === 'v.m.chenzhongtech.com') return target;
  return `${PAGE_HOST}${parsed.pathname}${parsed.search}`;
}

/** Slice one JSON object out of `html` starting at `start` (a `{`), by brace matching. */
function sliceObject(html, start) {
  let depth = 0;
  let inString = false;
  let quote = '';
  let escaped = false;
  for (let i = start; i < html.length; i++) {
    const ch = html[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === quote) inString = false;
      continue;
    }
    if (ch === '"' || ch === "'") { inString = true; quote = ch; continue; }
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        try { return JSON.parse(html.slice(start, i + 1)); } catch { return null; }
      }
    }
  }
  return null;
}

/**
 * `window.INIT_STATE` can appear more than once (the shell ships an empty `{}`
 * before the real payload), so keep scanning until one parses to data.
 */
function readInitState(html) {
  const marker = 'window.INIT_STATE';
  let from = 0;
  for (;;) {
    const at = html.indexOf(marker, from);
    if (at < 0) return null;
    from = at + marker.length;
    const brace = html.indexOf('{', at);
    if (brace < 0) return null;
    const parsed = sliceObject(html, brace);
    if (parsed && typeof parsed === 'object' && Object.keys(parsed).length) return parsed;
  }
}

/** Top-level keys are obfuscated (every char +1) while values stay plain JSON. */
function findDeep(node, predicate, depth = 0) {
  if (!node || depth > 7) return null;
  if (Array.isArray(node)) {
    for (const item of node) {
      const hit = findDeep(item, predicate, depth + 1);
      if (hit) return hit;
    }
    return null;
  }
  if (typeof node !== 'object') return null;
  if (predicate(node)) return node;
  for (const value of Object.values(node)) {
    const hit = findDeep(value, predicate, depth + 1);
    if (hit) return hit;
  }
  return null;
}

const firstUrl = (list) => (Array.isArray(list) ? (list[0]?.url || '') : '');
const num = (v) => (typeof v === 'number' ? v : Number(v) || 0);
const toHttps = (u) => String(u || '').replace(/^http:\/\//i, 'https://');

/**
 * 图集的全部图片地址。
 * 快手把多图放在 `photo.atlas`（少数版本在 `photo.ext_params.atlas`），
 * 形状为 `{cdn: 'p2.a.yximgs.com', list: ['/ufile/atlas/xxx.jpg', ...]}`；
 * cdn 可能是字符串或 `[{cdn}]`，list 里可能是纯路径或 `{url}`。
 * 单图（SINGLE_PICTURE）没有 atlas，只有 `coverUrls`，由调用方兜底。
 */
export function kuaishouAtlasImages(photo) {
  const atlas = photo?.atlas || photo?.ext_params?.atlas;
  const list = Array.isArray(atlas?.list) ? atlas.list : [];
  if (!list.length) return [];
  const rawCdn = Array.isArray(atlas.cdn) ? (atlas.cdn[0]?.cdn || atlas.cdn[0] || '') : (atlas.cdn || '');
  const base = String(rawCdn).replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  const urls = [];
  for (const item of list) {
    const path = typeof item === 'string' ? item : (item?.url || item?.path || '');
    if (!path) continue;
    if (/^https?:\/\//i.test(path)) urls.push(toHttps(path));
    else if (base) urls.push(toHttps(`https://${base}${path.startsWith('/') ? '' : '/'}${path}`));
  }
  return urls;
}

/* ------------------------------------------------------------------ */
/* Normalizers — output mirrors the Douyin shapes so the UI is shared   */
/* ------------------------------------------------------------------ */

function normalizePhoto(photo) {
  const hasVideo = Array.isArray(photo.mainMvUrls) && photo.mainMvUrls.length > 0;
  const width = num(photo.width);
  const height = num(photo.height);
  const eid = String(photo.photoId || '');
  const sound = photo.soundTrack || {};
  const qualities = hasVideo
    ? photo.mainMvUrls.map((item, i) => ({
      quality: i === 0 ? 'origin' : `backup${i}`,
      label: i === 0 ? '原画' : `备用线路 ${i}`,
      url: toHttps(item.url),
      video_id: '',
      resolution: height,
      codec: 'H.264',
      bitrate: 0,
      watermark: false,
    }))
    : [];

  const atlas = hasVideo ? null : (photo.atlas || photo.ext_params?.atlas || null);
  const atlasURLs = atlas ? kuaishouAtlasImages(photo) : [];
  const imageSizes = Array.isArray(atlas?.size) ? atlas.size : [];
  const imageUrls = hasVideo
    ? []
    : (atlasURLs.length ? atlasURLs : [toHttps(firstUrl(photo.coverUrls))].filter(Boolean));

  return {
    platform: 'kuaishou',
    id: eid,
    type: hasVideo ? 'video' : 'images',
    desc: photo.caption || '',
    create_time: num(photo.timestamp),
    share_url: `https://www.kuaishou.com/short-video/${eid}`,
    author: {
      sec_uid: '',
      uid: String(photo.userId || ''),
      nickname: photo.userName || '',
      unique_id: '',
      eid: String(photo.userEid || ''),
      avatar: toHttps(photo.headUrl),
      signature: '',
    },
    stats: {
      digg: num(photo.likeCount),
      comment: num(photo.commentCount),
      collect: 0,
      share: num(photo.forwardCount) || num(photo.shareCount),
      play: num(photo.viewCount),
    },
    cover: {
      url: toHttps(firstUrl(photo.coverUrls)) || imageUrls[0] || '',
      width,
      height,
    },
    dynamic_cover: '',
    duration: num(photo.duration),
    music: sound.name ? {
      title: sound.name,
      author: sound.artist || '',
      url: '',
      cover: toHttps(firstUrl(sound.imageUrls)),
    } : { title: '', author: '', url: '', cover: '' },
    video: {
      video_id: '',
      width,
      height,
      ratio: height && width ? `${width}:${height}` : '',
      qualities,
      default_url: qualities[0]?.url || '',
    },
    images: imageUrls.map((url, i) => ({
      url,
      download_url: url,
      width: num(imageSizes[i]?.w) || width,
      height: num(imageSizes[i]?.h) || height,
    })),
  };
}

function normalizeFeedItem(item) {
  const living = !!item.living;
  const isVideo = /VIDEO/i.test(String(item.photoType || ''));
  return {
    platform: 'kuaishou',
    id: String(item.photoId || ''),
    type: living ? 'live' : (isVideo ? 'video' : 'images'),
    desc: item.caption || '',
    create_time: num(item.timestamp),
    duration: num(item.duration),
    cover: {
      url: toHttps(item.coverUrl || firstUrl(item.coverUrls)),
      width: num(item.width),
      height: num(item.height),
    },
    stats: {
      digg: num(item.likeCount),
      comment: num(item.commentCount),
      collect: 0,
      share: num(item.forwardCount),
      play: num(item.viewCount),
    },
    living,
  };
}

function normalizeUser(profile, counts = {}, extras = {}) {
  const fan = counts.fan ?? profile.fan ?? 0;
  const photoCount = counts.photo ?? profile.photo ?? 0;
  return {
    platform: 'kuaishou',
    sec_uid: '',
    uid: String(profile.user_id || ''),
    eid: String(profile.eid || ''),
    unique_id: String(profile.kwaiId || ''),
    short_id: '',
    nickname: profile.user_name || '',
    avatar: toHttps(profile.headurl || firstUrl(profile.headurls) || firstUrl(profile.bigHeadUrls)),
    signature: profile.user_text || '',
    follower_count: num(fan),
    following_count: num(counts.follow ?? profile.follow),
    aweme_count: num(photoCount),
    total_favorited: 0,
    live_status: extras.living ? 1 : 0,
    room_id: '',
    web_rid: extras.living ? String(profile.kwaiId || profile.eid || '') : '',
    room: null,
    verified: !!profile.verified,
  };
}

function normalizeRoom(room, requestedId) {
  const stream = room.liveStream || {};
  const owner = stream.user || {};
  const streams = [];

  for (const group of stream.multiResolutionHlsPlayUrls || []) {
    const url = toHttps((group.urls || [])[0]?.url || '');
    if (!url) continue;
    streams.push({ quality: group.type || group.name || `q${streams.length}`, label: group.name || group.shortName || '直播', hls: url, flv: '' });
  }
  if (!streams.length && stream.hlsPlayUrl) {
    streams.push({ quality: 'origin', label: '原画', hls: toHttps(stream.hlsPlayUrl), flv: '' });
  }
  const flv = toHttps((stream.playUrls || [])[0]?.url || '');
  if (flv) {
    if (streams.length) streams[streams.length - 1].flv = flv;
    else streams.push({ quality: 'origin', label: '原画', hls: '', flv });
  }

  const live = !!stream.living && streams.length > 0;
  return {
    platform: 'kuaishou',
    room_id: String(stream.liveStreamId || ''),
    web_rid: String(owner.kwaiId || requestedId || ''),
    title: stream.caption || '',
    status: live ? 2 : 4,
    status_str: live ? 'LIVE' : 'ENDED',
    is_live: live,
    owner: {
      uid: String(owner.user_id || ''),
      sec_uid: '',
      nickname: visibleName(owner.user_name, '快手主播'),
      avatar: toHttps(owner.headurl || firstUrl(owner.headurls)),
    },
    cover: toHttps(stream.coverUrl || stream.originCoverUrl || ''),
    online: Number(String(room.currentWatching || '').replace(/\D/g, '')) || 0,
    online_str: room.currentWatching ? `${room.currentWatching} 人观看` : '',
    like_count: num(stream.likeUserCount),
    total_user_str: '',
    default_resolution: streams[0]?.quality || '',
    streams,
    counts: {
      fan: num(room.counts?.fanCount),
      follow: num(room.counts?.followCount),
      photo: num(room.counts?.photoCount),
    },
    // Danmaku needs the livejs websocket, which rejects every handshake we can
    // produce from the edge (see README notes); the page renders a notice.
    danmaku: false,
  };
}

/* ------------------------------------------------------------------ */
/* Public endpoints                                                    */
/* ------------------------------------------------------------------ */

export async function getKuaishouPhoto(id) {
  const key = safeId(id);
  if (!key) throw new DouyinError('作品 ID 不正确', 'BAD_INPUT', 400);
  const state = readInitState(await fetchTarget(`${PAGE_HOST}/fw/photo/${key}`));
  const photo = findDeep(state, (node) => node.photoId !== undefined && Array.isArray(node.mainMvUrls));
  if (!photo) throw new DouyinError('作品不存在、已删除或暂不公开', 'NOT_FOUND', 404);
  return normalizePhoto(photo);
}

export async function getKuaishouUser(query) {
  const target = await pageTarget(query, 'user');
  const state = readInitState(await fetchTarget(target));

  const profile = findDeep(state, (node) => node.profile && node.profile.eid)?.profile
    || findDeep(state, (node) => node.eid && node.user_name);
  if (!profile) {
    throw new DouyinError(
      '快手主页要粘贴 App 分享链接（分享 → 复制链接）；只输入快手号拿不到主页数据',
      'NEED_SHARE_LINK',
      400,
    );
  }

  const feeds = findDeep(state, (node) => Array.isArray(node.feeds))?.feeds || [];
  const posts = feeds.filter((item) => item && item.photoId).map(normalizeFeedItem);
  const living = posts.some((post) => post.type === 'live');
  // The Cloudflare-facing variant omits ownerCount; fall back to an empty set
  // so the UI can hide the counters instead of printing zeros.
  const counts = findDeep(state, (node) => node.fan !== undefined && node.photo !== undefined) || {};

  return {
    platform: 'kuaishou',
    user: normalizeUser(profile, counts, { living }),
    posts,
    cursor: 0,
    has_more: false,
    note: '快手游客页只给出首屏作品；更多作品请在快手 App 内查看。',
  };
}

async function loadLiveRoom(id) {
  const target = await pageTarget(id, 'live');
  const state = readInitState(await fetchTarget(target));
  const room = findDeep(state, (node) => node.liveStream && typeof node.liveStream === 'object');
  if (!room) {
    throw new DouyinError(
      '直播间信息要粘贴 App 分享的完整链接；只输入快手号或房间号拿不到直播数据',
      'NEED_SHARE_LINK',
      400,
    );
  }
  return room;
}

export async function getKuaishouLive(id) {
  const room = await loadLiveRoom(id);
  // The share URL is the input, but the fallback label should still be a room id.
  return normalizeRoom(room, parseKuaishouUrl(String(id))?.id || safeId(id));
}

/* ------------------------------------------------------------------ */
/* Comments                                                            */
/* ------------------------------------------------------------------ */

// Some accounts use invisible characters as their name; fall back to a label
// so the row does not render as an empty gap.
const visibleName = (value, fallback) => (/[\u4e00-\u9fa5A-Za-z0-9]/.test(String(value || '')) ? value : fallback);

const commentUser = (node) => ({
  uid: String(node.author_id || node.user_id || ''),
  nickname: visibleName(node.author_name || node.authorName, '快手用户'),
  avatar: toHttps(node.headurl || firstUrl(node.headurls)),
});

// Shaped like the Douyin comment objects so both platforms share one renderer.
// Kuaishou threads are two levels deep, so replies are flattened on the way out
// instead of recursing again.
function normalizeComment(node, subComments = []) {
  const base = {
    id: String(node.comment_id || ''),
    text: String(node.content || ''),
    create_time: num(node.timestamp),
    likes: num(node.likedCount),
    reply_total: num(node.subCommentCount),
    ip_label: String(node.authorArea || ''),
    is_author: false,
    reply_to: String(node.replyToUserName || ''),
    user: commentUser(node),
    sub_comments: [],
  };
  base.sub_comments = (subComments || []).map((reply) => ({
    ...normalizeComment(reply),
    reply_total: 0,
  }));
  return base;
}

/**
 * Work comments. The H5 REST endpoint answers only when the request is a
 * POST with a JSON body — a GET with the same params returns `{"result":1}`
 * and no rows, which is why this path looked unreachable at first.
 */
async function fetchCommentsRaw(photoId, pcursor = '', rootCommentId = '') {
  const pid = safeId(photoId);
  if (!pid) throw new DouyinError('作品 ID 不正确', 'BAD_INPUT', 400);

  // The same endpoint serves both levels: pass `rootCommentId` and it answers
  // with that comment's replies instead of the first page of the thread.
  const body = { photoId: pid, pcursor: String(pcursor || '').slice(0, 64) };
  if (rootCommentId) body.rootCommentId = safeId(rootCommentId);

  const res = await fetch(`${PAGE_HOST}/rest/wd/photo/comment/list?kpn=KUAISHOU&kpf=PC_WEB`, {
    method: 'POST',
    headers: { ...PAGE_HEADERS, 'content-type': 'application/json', cookie: guestCookie() },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw new DouyinError('评论加载失败，请稍后重试', 'UPSTREAM', 502);

  const data = await res.json();
  if (data.result !== 1) throw new DouyinError('评论加载失败，请稍后重试', 'UPSTREAM', 502);
  return data;
}

/** First page (or next page) of root comments, with any inline replies. */
export async function getKuaishouComments(photoId, pcursor = '') {
  const data = await fetchCommentsRaw(photoId, pcursor);
  const subs = data.subCommentsMap || {};
  const roots = (data.rootComments || []).map((node) => normalizeComment(node, (subs[String(node.comment_id || '')] || {}).subComments || []));

  const cursor = String(data.pcursor || '');
  return {
    platform: 'kuaishou',
    total: num(data.commentCount),
    cursor,
    has_more: !!cursor && cursor !== 'no_more',
    comments: roots,
  };
}

/** Replies under one root comment ("查看更多回复"). */
export async function getKuaishouReplies(photoId, rootCommentId, pcursor = '') {
  const data = await fetchCommentsRaw(photoId, pcursor, rootCommentId);
  const bucket = (data.subCommentsMap || {})[String(rootCommentId)] || {};
  const cursor = String(bucket.pcursor || '');
  const root = (data.rootComments || []).find((node) => String(node.comment_id) === String(rootCommentId));
  return {
    platform: 'kuaishou',
    total: num(root?.subCommentCount),
    cursor,
    has_more: !!cursor && cursor !== 'no_more',
    comments: (bucket.subComments || []).map((node) => normalizeComment(node)),
  };
}