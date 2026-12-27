import { DouyinError, timeoutSignal } from './douyin.js';
import {
  BROWSER_UA, num, toHttps, extractHttpUrls, hostMatches, followRedirects, emptyMusic,
} from './parse-utils.js';

const DOUBAO_HOSTS = ['doubao.com'];
const ORIGIN = 'https://www.doubao.com';
const TTL_COOKIE_MS = 10 * 60 * 1000;
const SALT_HEX = '4dd4c2e6b83162090e52b3c7a6733ba41cb2462b829ab58a196b39db57177524f49baf7f08e8d68d26a72e37c1a95a2f1f05a51892aef2949732b62a38aadd58';

const SHARE_APIS = {
  alice: {
    method: 'POST',
    url: `${ORIGIN}/alice/message/share/get`,
    body: (id) => JSON.stringify({ share_id: id }),
  },
  snapshot: {
    method: 'POST',
    buildUrl: (id) => `${ORIGIN}/samantha/thread/share/snapshot/get?share_id=${encodeURIComponent(id)}&need_bot=false`,
    body: () => '{}',
  },
  im: {
    method: 'POST',
    url: `${ORIGIN}/im/message/share/get?samantha_web=1`,
    body: (id) => JSON.stringify({ share_id: id, need_bot_info: true }),
  },
  collection: {
    method: 'GET',
    buildUrl: (id) => `${ORIGIN}/samantha/collection/thread/share?share_id=${encodeURIComponent(id)}&need_bot=false`,
  },
  bookmark: {
    method: 'POST',
    buildUrl: (id) => `${ORIGIN}/samantha/bookmark/dir/share/conversation/get?share_id=${encodeURIComponent(id)}&need_bot=false`,
    body: () => '{}',
  },
};

let cachedGuest = { ttwid: '', at: 0 };

export const isDoubaoHost = (host) => hostMatches(host, DOUBAO_HOSTS);

export function extractDoubaoUrl(text) {
  return extractHttpUrls(text).find((u) => {
    try { return isDoubaoHost(new URL(u).hostname); } catch { return false; }
  }) || '';
}

function idFromUrlString(raw) {
  try {
    const u = new URL(String(raw || ''));
    if (!isDoubaoHost(u.hostname)) return '';
    const qid = u.searchParams.get('share_id') || u.searchParams.get('video_id') || u.searchParams.get('vid') || '';
    if (/^[A-Za-z0-9_-]{6,}$/.test(qid)) return qid;
    const m = u.pathname.match(/\/(?:thread|share)\/([A-Za-z0-9_-]{6,})/);
    return m ? m[1] : '';
  } catch { return ''; }
}

export function parseDoubaoUrl(raw) {
  try {
    const u = new URL(String(raw || ''));
    if (!isDoubaoHost(u.hostname)) return null;
    const id = idFromUrlString(u.toString());
    if (!id) return null;
    return { platform: 'doubao', type: 'video', id, url: u.toString() };
  } catch { return null; }
}

export async function resolveDoubao(text) {
  const input = String(text || '').trim();
  if (!input) throw new DouyinError('请粘贴豆包分享链接或 share_id', 'BAD_INPUT', 400);
  if (input.length > 2000) throw new DouyinError('内容过长，请只粘贴分享口令或链接', 'BAD_INPUT', 400);

  if (/^[A-Za-z0-9_-]{6,}$/.test(input) && !/^https?:/i.test(input)) {
    return { platform: 'doubao', type: 'video', id: input, url: `${ORIGIN}/thread/${input}` };
  }

  const url = extractDoubaoUrl(input);
  if (!url) throw new DouyinError('没有找到豆包链接，请检查是否复制完整', 'BAD_INPUT', 400);
  const direct = parseDoubaoUrl(url);
  if (direct) return direct;

  const finalUrl = await followRedirects(url, {
    domains: DOUBAO_HOSTS,
    headers: { Referer: `${ORIGIN}/` },
    maxHops: 6,
  });
  const resolved = parseDoubaoUrl(finalUrl);
  if (resolved) return resolved;
  throw new DouyinError('未能从豆包链接中提取分享 ID', 'UNSUPPORTED_URL', 400);
}

function base64ToBytes(input) {
  const s = String(input || '').trim()
    .replace(/-/g, '+')
    .replace(/_/g, '/')
    .replace(/\$/g, '+')
    .replace(/@/g, '/')
    .replace(/#/g, '=')
    .replace(/[^A-Za-z0-9+/=]/g, '');
  if (!s) return new Uint8Array(0);
  const padded = s + '='.repeat((4 - (s.length % 4)) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

function isPrintableAscii(bytes) {
  for (let i = 0; i < bytes.length; i += 1) {
    const b = bytes[i];
    if (b === 9 || b === 10 || b === 13) continue;
    if (b < 32 || b > 126) return false;
  }
  return bytes.length > 0;
}

function bytesToAscii(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 1) s += String.fromCharCode(bytes[i]);
  return s;
}

function hexToBytes(hex) {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i += 1) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

async function decryptQAAB(data, keySeed) {
  const seed = base64ToBytes(keySeed);
  if (!seed.length) return '';
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return '';
  const salt = hexToBytes(SALT_HEX);
  const d1 = new Uint8Array(await subtle.digest('SHA-512', seed.slice(0, 32)));
  const buf = new Uint8Array(d1.length + salt.length);
  buf.set(d1, 0);
  buf.set(salt, d1.length);
  const d2 = new Uint8Array(await subtle.digest('SHA-512', buf));
  const key = d2.slice(0, 16);
  const iv = d2.slice(16, 32);

  let candidates;
  if (data.length >= 4 && data[0] === 0xa8 && data[1] === 0x00 && data[2] === 0x01 && data[3] === 0x00) {
    candidates = [
      [data.slice(4), key, iv],
      [data.slice(4), iv, key],
    ];
    if (data.length > 36) {
      candidates.push([data.slice(36), key, data.slice(20, 36)]);
      candidates.push([data.slice(36), key, iv]);
    }
  } else {
    candidates = [[data, key, iv]];
  }

  for (const [payload, k, ivBytes] of candidates) {
    if (!payload.length || payload.length % 16 !== 0) continue;
    try {
      const ck = await subtle.importKey('raw', k, { name: 'AES-CBC' }, false, ['decrypt']);
      const plain = new Uint8Array(await subtle.decrypt({ name: 'AES-CBC', iv: ivBytes }, ck, payload));
      if (isPrintableAscii(plain)) {
        const url = bytesToAscii(plain).trim();
        if (/^https?:\/\//i.test(url)) return url;
      }
    } catch { /* try next candidate */ }
  }
  return '';
}

export async function decodeDoubaoMainUrl(token, keySeed = '') {
  const raw = String(token || '').trim();
  if (/^https?:\/\//i.test(raw)) return raw;
  if (!raw) return '';
  try {
    const bytes = base64ToBytes(raw);
    if (isPrintableAscii(bytes)) {
      const plain = bytesToAscii(bytes).trim();
      if (/^https?:\/\//i.test(plain)) return plain;
    }
    if (keySeed) {
      const body = bytes.length >= 4 && bytesToAscii(bytes.slice(0, 4)) === 'qAAB' ? bytes.slice(4) : bytes;
      const url = await decryptQAAB(body, keySeed);
      if (url) return url;
    }
  } catch { /* ignore */ }
  return '';
}

export function isDoubaoWatermarkUrl(url) {
  const s = String(url || '');
  if (!s) return true;
  if (/video_gen_watermark|watermark_dyn|watermark_v_sec|watermark_1_5|watermark_1_6/i.test(s)) return true;
  try {
    const u = new URL(s);
    for (const key of ['lr', 'logo_type']) {
      const v = u.searchParams.get(key) || '';
      if (/watermark/i.test(v) && !/unwatermarked/i.test(v)) return true;
    }
  } catch { /* ignore */ }
  return false;
}

async function getGuestTtwid(force = false) {
  if (!force && cachedGuest.ttwid && Date.now() - cachedGuest.at < TTL_COOKIE_MS) return cachedGuest.ttwid;
  const res = await fetch(`${ORIGIN}/chat/`, {
    headers: { 'user-agent': BROWSER_UA, Accept: 'text/html,application/xhtml+xml' },
    signal: timeoutSignal(10000),
  }).catch(() => null);
  if (!res) return '';
  let cookieTtwid = '';
  const setCookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
  for (const sc of setCookies) {
    const m = String(sc).match(/(?:^|;\s*)ttwid=([^;]+)/);
    if (m) cookieTtwid = m[1];
  }
  const html = await res.text().catch(() => '');
  if (!cookieTtwid) {
    const m = html.match(/"ttwid"\s*:\s*"([^"]+)"/);
    if (m) cookieTtwid = m[1];
  }
  await res.body?.cancel().catch(() => {});
  if (cookieTtwid) cachedGuest = { ttwid: cookieTtwid, at: Date.now() };
  return cookieTtwid;
}

async function fetchShareApi(kind, id, cookie) {
  const api = SHARE_APIS[kind];
  const url = api.buildUrl ? api.buildUrl(id) : api.url;
  const headers = {
    'user-agent': BROWSER_UA,
    Accept: 'application/json, text/plain, */*',
    Origin: ORIGIN,
    Referer: `${ORIGIN}/`,
  };
  if (api.method === 'POST') headers['Content-Type'] = 'application/json';
  if (cookie) headers.Cookie = cookie;
  const res = await fetch(url, {
    method: api.method,
    headers,
    ...(api.method === 'POST' ? { body: api.body ? api.body(id) : '{}' } : {}),
    signal: timeoutSignal(10000),
  }).catch(() => null);
  if (!res) return null;
  if (!res.ok) { await res.body?.cancel().catch(() => {}); return null; }
  return res.json().catch(() => null);
}

function isShareOk(json) {
  if (!json || typeof json !== 'object') return false;
  const code = json.code !== undefined ? Number(json.code) : Number(json.status_code);
  return code === 0 && json.data && typeof json.data === 'object';
}

function isExpiredShare(json) {
  if (!json || typeof json !== 'object') return false;
  const code = Number(json.code ?? json.status_code ?? 0);
  if ([621000008, 621000009, 621000010].includes(code)) return true;
  const msg = String(json.msg || json.message || json.errmsg || '');
  return /失效|过期|不存在|已删除/.test(msg);
}

function decodeEntities(html) {
  return String(html || '')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function deepFindData(node, depth = 0) {
  if (depth > 8 || node === null || node === undefined) return null;
  if (typeof node === 'string') {
    if (node.length < 20 || (!node.startsWith('{') && !node.startsWith('['))) return null;
    try { return deepFindData(JSON.parse(node), depth + 1); } catch { return null; }
  }
  if (Array.isArray(node)) {
    for (const item of node) {
      const found = deepFindData(item, depth + 1);
      if (found) return found;
    }
    return null;
  }
  if (typeof node === 'object') {
    if (node.message_snapshot || node.message_list || node.messages || node.creation_block || node.content_block) return node;
    for (const v of Object.values(node)) {
      const found = deepFindData(v, depth + 1);
      if (found) return found;
    }
  }
  return null;
}

async function fetchSharePageData(shareUrl, cookie) {
  const res = await fetch(shareUrl, {
    headers: { 'user-agent': BROWSER_UA, Accept: 'text/html', ...(cookie ? { Cookie: cookie } : {}) },
    signal: timeoutSignal(10000),
  }).catch(() => null);
  if (!res) return null;
  if (!res.ok) { await res.body?.cancel().catch(() => {}); return null; }
  const html = await res.text().catch(() => '');
  const scripts = html.matchAll(/<script[^>]*data-fn-name="r"[^>]*data-fn-args="([^"]+)"[^>]*>/g);
  for (const m of scripts) {
    try {
      const args = JSON.parse(decodeEntities(m[1]));
      const found = deepFindData(args);
      if (found) return found;
    } catch { /* try next script */ }
  }
  return null;
}

async function signFileUrls(uris, type, cookie, referer) {
  if (!uris.length) return new Map();
  const ttwid = cookie ? '' : await getGuestTtwid();
  const ck = cookie || (ttwid ? `ttwid=${ttwid}` : '');
  const body = type === 'image'
    ? { uris, type: 'image', format: 'png', expire_second: 604800 }
    : { uris, type: 'file' };
  const res = await fetch(`${ORIGIN}/alice/message/get_file_url?version_code=20800&language=zh&device_platform=web&aid=497858&real_aid=497858&samantha_web=1&web_platform=browser&use-olympus-account=1`, {
    method: 'POST',
    headers: {
      'user-agent': BROWSER_UA,
      'Content-Type': 'application/json',
      Origin: ORIGIN,
      Referer: referer || `${ORIGIN}/`,
      ...(ck ? { Cookie: ck } : {}),
    },
    body: JSON.stringify(body),
    signal: timeoutSignal(10000),
  }).catch(() => null);
  const out = new Map();
  if (!res || !res.ok) { await res?.body?.cancel().catch(() => {}); return out; }
  const j = await res.json().catch(() => null);
  if (Number(j?.code) !== 0 || !Array.isArray(j?.data?.file_urls)) return out;
  for (const item of j.data.file_urls) {
    if (!item) continue;
    const url = item.main_url || item.url || item.back_url || '';
    const key = item.uri || item.file_uri || '';
    if (key && url) out.set(key, toHttps(url));
  }
  return out;
}

function isNoiseImageUrl(url) {
  return /user-avatar|avatar|eden-cn|bytednsdoc\.com|icon|emoji|logo/i.test(url);
}

function parseVideoModelString(raw) {
  if (!raw) return null;
  if (typeof raw === 'object') return raw;
  if (typeof raw !== 'string') return null;
  try { return JSON.parse(raw.replace(/`/g, '')); } catch { return null; }
}

function buildVideoCandidate(vid, source, fallbackMeta = {}) {
  const vm = parseVideoModelString(source?.video_model) || {};
  const poster = source?.poster_url || vm.poster_url || source?.cover?.image_thumb?.url || source?.cover_url || '';
  return {
    id: vid,
    fallbackApi: source?.fallback_api || vm.fallback_api || fallbackMeta.fallbackApi || '',
    keySeed: extractKeySeed(source) || vm.key_seed || fallbackMeta.keySeed || '',
    inlineModel: vm.video_list ? vm : (fallbackMeta.inlineModel || null),
    poster: toHttps(poster) || '',
    width: num(source?.width || source?.vwidth) || num(vm.video_list && Object.values(vm.video_list)[0]?.vwidth) || 0,
    height: num(source?.height || source?.vheight) || num(vm.video_list && Object.values(vm.video_list)[0]?.vheight) || 0,
    duration: num(source?.video_duration) || num(vm.video_duration) || num(source?.duration) || 0,
  };
}

function collectFromBlocks(root, acc) {
  const seenBlocks = new WeakSet();
  const pushVideo = (cand) => {
    const idx = acc.videos.findIndex((v) => v.id === cand.id);
    if (idx === -1) { acc.videos.push(cand); return; }
    const cur = acc.videos[idx];
    acc.videos[idx] = {
      ...cur,
      fallbackApi: cur.fallbackApi || cand.fallbackApi,
      keySeed: cur.keySeed || cand.keySeed,
      inlineModel: cur.inlineModel || cand.inlineModel,
      poster: cur.poster || cand.poster,
      width: cur.width || cand.width,
      height: cur.height || cand.height,
      duration: cur.duration || cand.duration,
    };
  };
  const walk = (node, depth) => {
    if (depth > 12 || node === null || node === undefined) return;
    if (typeof node === 'string') {
      const s = node.trim();
      if ((s.startsWith('{') || s.startsWith('[')) && s.length < 2_000_000) {
        try { walk(JSON.parse(s), depth + 1); } catch { /* not json */ }
      }
      return;
    }
    if (typeof node !== 'object') return;
    if (seenBlocks.has(node)) return;
    seenBlocks.add(node);

    if (Array.isArray(node)) {
      for (const item of node) walk(item, depth + 1);
      return;
    }

    for (const key of ['creation_block', 'gen_image_block']) {
      const b = node[key];
      if (b && typeof b === 'object') walk(b, depth + 1);
    }
    for (const key of ['creations', 'images', 'image_list', 'image_infos']) {
      if (Array.isArray(node[key])) {
        for (const item of node[key]) {
          if (!item || typeof item !== 'object') continue;
          if (item.video && typeof item.video === 'object') {
            const vid = item.video.vid || item.video.video_id;
            if (typeof vid === 'string' && /^v[0-9a-z]{10,}$/i.test(vid)) {
              pushVideo(buildVideoCandidate(vid, item.video, { keySeed: acc.keySeed }));
            }
            continue;
          }
          const candidates = [item.image_ori_raw, item.image_raw, item.image_ori, item.image_preview, item.image_thumb];
          let direct = '';
          for (const c of candidates) {
            if (c && typeof c.url === 'string' && /^https?:\/\//i.test(c.url)) { direct = c.url; break; }
          }
          if (direct) acc.imageUrls.push(direct);
          const uri = item.uri || item.image_uri || item.file_key || item.key || '';
          if (!direct && typeof uri === 'string' && uri) acc.imageUris.push(uri);
        }
      }
    }

    const vidCandidate = node.vid || node.video_id;
    if (typeof vidCandidate === 'string' && /^v[0-9a-z]{10,}$/i.test(vidCandidate)) {
      pushVideo(buildVideoCandidate(vidCandidate, node, { keySeed: acc.keySeed }));
    }
    if (typeof node.key_seed === 'string' && node.key_seed && !acc.keySeed) acc.keySeed = node.key_seed;
    if (node.video_model && typeof node.video_model === 'string') {
      const vm = parseVideoModelString(node.video_model);
      if (vm) walk(vm, depth + 1);
    }
    if (node.type === 'mp4' || (node.uri && String(node.uri).endsWith('.mp4'))) {
      if (node.uri) acc.fileUris.push(String(node.uri));
      if (node.url) acc.fileUrls.push(String(node.url));
    }
    if (typeof node.uri === 'string' && node.uri.includes('rc_gen_image/')) acc.imageUris.push(node.uri);
    if (typeof node.url === 'string' && /^https?:\/\/aka\.doubaocdn\.com\/s\//i.test(node.url)) acc.deliveryUrls.push(node.url);

    for (const [k, v] of Object.entries(node)) {
      if (k === 'user' || k === 'bot' || k === 'author' || k === 'avatar' || k === 'avatar_url' || k === 'bot_info') continue;
      walk(v, depth + 1);
    }
  };
  walk(root, 0);
}

function extractKeySeed(node) {
  if (typeof node?.key_seed === 'string') return node.key_seed;
  return '';
}

function findKeySeedInJson(root) {
  const stack = [root];
  const seen = new WeakSet();
  let count = 0;
  while (stack.length && count < 8000) {
    const cur = stack.pop();
    count += 1;
    if (!cur || typeof cur !== 'object') continue;
    if (seen.has(cur)) continue;
    seen.add(cur);
    if (typeof cur.key_seed === 'string' && cur.key_seed) return cur.key_seed;
    if (typeof cur.video_model === 'string' && cur.video_model.includes('key_seed')) {
      const m = cur.video_model.match(/"key_seed"\s*:\s*"([^"]+)"/);
      if (m) return m[1];
    }
    for (const v of Object.values(cur)) {
      if (typeof v === 'string' && v.includes('key_seed=')) {
        const m = v.match(/key_seed=([^&"'\s]+)/);
        if (m) return m[1];
      } else if (v && typeof v === 'object') stack.push(v);
    }
  }
  return '';
}

function rewriteFallbackApi(api) {
  try {
    const u = new URL(api);
    u.searchParams.set('force_fids', 'original');
    u.searchParams.set('logo_type', 'unwatermarked');
    u.searchParams.set('codec_type', '8');
    u.searchParams.set('channel', 'no');
    return u.toString();
  } catch { return api; }
}

async function fetchVideoModel(fallbackApi, videoId, cookie) {
  if (fallbackApi) {
    const res = await fetch(rewriteFallbackApi(fallbackApi), {
      headers: { 'user-agent': BROWSER_UA, Referer: `${ORIGIN}/`, Accept: 'application/json' },
      signal: timeoutSignal(12000),
    }).catch(() => null);
    if (res && res.ok) {
      const j = await res.json().catch(() => null);
      if (j) return { fplay: j, keySeed: findKeySeedInJson(j) };
    } else if (res) {
      await res.body?.cancel().catch(() => {});
    }
  }
  if (cookie) {
    const res = await fetch('https://api-normal.doubao.com/alice/resource/get_video_model?logo_type=unwatermarked', {
      method: 'POST',
      headers: {
        'user-agent': 'Apifox/1.0.0 (https://apifox.com)',
        'Content-Type': 'application/json',
        Cookie: cookie,
        Origin: ORIGIN,
        Referer: `${ORIGIN}/`,
      },
      body: JSON.stringify({ params: [{ uri: videoId, resource_id: null, logo_type: 'unwatermarked' }] }),
      signal: timeoutSignal(12000),
    }).catch(() => null);
    if (res && res.ok) {
      const j = await res.json().catch(() => null);
      const rawModel = j?.data?.results?.[0]?.video_model_result?.video_model || j?.data?.video_model;
      if (typeof rawModel === 'string') {
        try {
          const parsed = JSON.parse(rawModel.replace(/`/g, ''));
          return { fplay: parsed, keySeed: findKeySeedInJson(parsed) };
        } catch { /* ignore */ }
      }
      if (rawModel && typeof rawModel === 'object') return { fplay: rawModel, keySeed: findKeySeedInJson(rawModel) };
    } else if (res) {
      await res.body?.cancel().catch(() => {});
    }
  }
  return null;
}

function pickVideoList(fplay) {
  const root = fplay?.video_info?.data || fplay?.data || fplay?.video_info || fplay;
  let vl = root?.video_list || fplay?.video_list || [];
  if (!Array.isArray(vl)) vl = vl && typeof vl === 'object' ? Object.values(vl) : [];
  return vl.filter((v) => v && (v.main_url || v.play_url));
}

function pickBestCandidate(list) {
  const score = (v) => {
    const q = String(v.quality || v.definition || '');
    const orig = /^(original|origin|source)$/i.test(q) || /原画/.test(q) ? 0 : 1;
    const qt = num(v.quality_type) || 99;
    const br = num(v.bitrate || v.real_bitrate) || 0;
    return [orig, qt, -br];
  };
  return [...list].sort((a, b) => {
    const sa = score(a);
    const sb = score(b);
    return sa[0] - sb[0] || sa[1] - sb[1] || sa[2] - sb[2];
  });
}

function stripWatermarkQueryFlag(url) {
  try {
    const u = new URL(url);
    for (const key of ['lr', 'logo_type']) {
      const val = u.searchParams.get(key) || '';
      if (/watermark/i.test(val) && !/unwatermarked/i.test(val)) u.searchParams.delete(key);
    }
    return u.toString();
  } catch { return ''; }
}

function mapDoubaoCodec(v) {
  const c = String(v.codec_type || '').toLowerCase();
  if (c === 'bytevc1' || c === 'h265' || c === 'hvc1') return 'H.265';
  if (c === 'h264' || c === 'avc1' || c === '264') return 'H.264';
  return '';
}

async function extractQualitiesFromModel(fplay, keySeed, watermarkFallback) {
  const best = pickBestCandidate(pickVideoList(fplay));
  const seen = new Set();
  const urls = [];
  for (const v of best) {
    const rawUrl = await decodeDoubaoMainUrl(v.main_url || v.play_url, keySeed || v.keySeed || '');
    let clean = toHttps(rawUrl || '');
    if (!clean || !/^https?:\/\//.test(clean)) continue;
    if (isDoubaoWatermarkUrl(clean)) {
      const stripped = stripWatermarkQueryFlag(clean);
      if (!stripped || isDoubaoWatermarkUrl(stripped)) continue;
      clean = stripped;
    }
    if (seen.has(clean)) continue;
    seen.add(clean);
    const codec = mapDoubaoCodec(v);
    urls.push({
      url: clean,
      quality: String(v.definition || v.quality || ''),
      width: num(v.width || v.vwidth),
      height: num(v.height || v.vheight),
      size: num(v.size || v.file_size),
      vheight: num(v.vheight || v.height),
      br: num(v.bitrate || v.real_bitrate),
      codec: codec || (watermarkFallback ? 'H.265' : 'H.264'),
      watermark: watermarkFallback,
    });
  }
  return urls.length ? urls : null;
}

async function resolveVideoQualities(video, cookie, keySeed) {
  const model = (video.fallbackApi || cookie) ? await fetchVideoModel(video.fallbackApi, video.id, cookie) : null;
  if (model) {
    const qs = await extractQualitiesFromModel(model.fplay, model.keySeed || video.keySeed || keySeed || '', false);
    if (qs?.length) return qs;
  }
  if (video.inlineModel) {
    const qs = await extractQualitiesFromModel(video.inlineModel, video.keySeed || keySeed || '', true);
    if (qs?.length) return qs;
  }
  return null;
}

export async function getDoubaoPost(input, options = {}) {
  const userCookie = String(options.cookie || '').trim();
  const target = await resolveDoubao(input);
  const id = target.id;
  const referer = target.url || `${ORIGIN}/thread/${id}`;

  const first = id[0];
  const order = [];
  if (first === 'c') order.push('collection');
  else if (first === 'd') order.push('bookmark');
  else if (first === 'x') order.push('im');
  else if (first === 'w') order.push('snapshot');
  if (!order.includes('alice')) order.push('alice');
  order.push('snapshot', 'im');

  let data = null;
  let expired = false;
  for (const kind of [...new Set(order)]) {
    const json = await fetchShareApi(kind, id, userCookie);
    if (isShareOk(json)) { data = json.data; break; }
    if (isExpiredShare(json)) expired = true;
  }
  if (!data) {
    data = await fetchSharePageData(referer, userCookie);
  }
  if (!data) {
    if (expired) throw new DouyinError('豆包分享已失效、不存在或已被删除', 'NOT_FOUND', 404);
    throw new DouyinError('豆包分享内容获取失败，请确认分享链接公开有效', 'UPSTREAM_BLOCKED', 502);
  }

  const acc = { imageUrls: [], imageUris: [], fileUris: [], fileUrls: [], videos: [], deliveryUrls: [], keySeed: '' };
  collectFromBlocks(data, acc);

  if (typeof data.video_url === 'string') acc.fileUrls.push(data.video_url);

  const images = [];
  const seenImg = new Set();
  for (const raw of acc.imageUrls) {
    const clean = toHttps(raw);
    if (!clean || seenImg.has(new URL(clean).pathname) || isNoiseImageUrl(clean)) continue;
    seenImg.add(new URL(clean).pathname);
    images.push({ url: clean, download_url: clean, width: 0, height: 0 });
  }

  const uniqueImgUris = [...new Set(acc.imageUris)].filter(Boolean).slice(0, 20);
  if (uniqueImgUris.length) {
    const signed = await signFileUrls(uniqueImgUris, 'image', userCookie, referer);
    for (const uri of uniqueImgUris) {
      const clean = signed.get(uri);
      if (!clean || isNoiseImageUrl(clean)) continue;
      try {
        const p = new URL(clean).pathname;
        if (seenImg.has(p)) continue;
        seenImg.add(p);
      } catch { /* ignore */ }
      images.push({ url: clean, download_url: clean, width: 0, height: 0 });
    }
  }

  const videoCandidates = [];
  const seenVideo = new Set();
  for (const v of acc.videos) {
    if (seenVideo.has(v.id)) continue;
    seenVideo.add(v.id);
    videoCandidates.push(v);
  }
  const fileUris = [...new Set(acc.fileUris)].slice(0, 5);
  if (!videoCandidates.length && fileUris.length) {
    const signed = await signFileUrls(fileUris, 'file', userCookie, referer);
    for (const uri of fileUris) {
      const u = signed.get(uri);
      if (u && !seenVideo.has(u)) { seenVideo.add(u); acc.fileUrls.push(u); }
    }
  }

  let chosenQualities = null;
  let chosenPoster = '';
  let chosenDuration = 0;
  let needsCookie = false;
  for (const v of videoCandidates.slice(0, 3)) {
    const qs = await resolveVideoQualities(v, userCookie, acc.keySeed);
    if (qs?.length) {
      chosenQualities = qs;
      chosenPoster = v.poster || '';
      chosenDuration = v.duration || 0;
      break;
    }
    if (!v.fallbackApi && !v.inlineModel && !userCookie) needsCookie = true;
  }

  const directFileVideo = acc.fileUrls.find((u) => /\.mp4(\?|$)|\/video\/|doubaocdn\.com/i.test(u) && !isDoubaoWatermarkUrl(u));
  if (!chosenQualities && directFileVideo) {
    chosenQualities = [{ url: toHttps(directFileVideo), quality: 'original', width: 0, height: 0, size: 0, vheight: 1080, br: 0, codec: 'H.264', watermark: false }];
  }

  const coverFromMsg = (() => {
    try {
      const s = JSON.stringify(data).match(/"poster_url"\s*:\s*"(https?:[^"]+)"/);
      return s ? s[1].replace(/\\u0026/g, '&').replace(/\\\//g, '/') : '';
    } catch { return ''; }
  })();

  const authorObj = data.author || data.bot || data.user || {};
  const nickname = authorObj.nickname || authorObj.name || authorObj.bot_name || '豆包创作者';
  const avatar = toHttps(authorObj.avatar_url || authorObj.avatar?.url || '') || '';
  const videoFallbackDesc = data.share_info?.share_name ? `${data.share_info.share_name} · 豆包 AI 视频` : '豆包 AI 视频';
  const desc = String(data.title || data.name || data.conversation_title || data.summary || data.share_info?.share_name || (chosenQualities?.length ? videoFallbackDesc : (images.length ? `豆包 AI 图片（共 ${images.length} 张）` : '豆包分享内容'))).slice(0, 300);
  const createTime = Math.floor(num(data.create_time || data.created_at || data.message_snapshot?.create_time || 0) / (num(data.create_time) > 1e11 ? 1000 : 1));
  const shareUrl = `${ORIGIN}/thread/${id}`;

  const base = {
    platform: 'doubao',
    id,
    desc,
    create_time: createTime || Math.floor(Date.now() / 1000),
    share_url: shareUrl,
    author: {
      sec_uid: '',
      uid: String(authorObj.uid || authorObj.id || ''),
      nickname: String(nickname),
      unique_id: '',
      eid: '',
      avatar,
      signature: '',
    },
    stats: { digg: 0, comment: 0, collect: 0, share: 0, play: 0 },
    duration: chosenDuration ? (chosenDuration > 1000 ? chosenDuration : chosenDuration * 1000) : 0,
    music: emptyMusic(),
    video: null,
    images: [],
  };

  if (chosenQualities?.length) {
    const w = chosenQualities[0].width || 1280;
    const h = chosenQualities[0].vheight || chosenQualities[0].height || 720;
    const cover = chosenPoster || images[0]?.url || '';
    return {
      ...base,
      type: 'video',
      cover: { url: cover, width: w, height: h },
      video: {
        video_id: videoCandidates[0]?.id || id,
        width: w,
        height: h,
        ratio: w && h ? `${w}:${h}` : '',
        qualities: chosenQualities.map((q, i) => ({
          quality: i === 0 ? 'hd' : `q${i}`,
          label: q.watermark
            ? (q.quality || `线路 ${i + 1}`)
            : (i === 0 ? (q.quality && !/^(original|origin)$/i.test(q.quality) ? `${q.quality} 原画` : '无水印原画') : (q.quality || `线路 ${i + 1}`)),
          url: q.url,
          video_id: videoCandidates[0]?.id || id,
          resolution: q.vheight || q.height || h,
          codec: q.codec || 'H.264',
          bitrate: q.br > 100000 ? Math.round(q.br / 1000) : q.br,
          watermark: !!q.watermark,
        })),
        default_url: chosenQualities[0].url,
      },
    };
  }

  if (images.length) {
    const cover = images[0].url;
    return {
      ...base,
      type: 'images',
      cover: { url: cover, width: 1080, height: 1080 },
      images,
    };
  }

  if (needsCookie) {
    throw new DouyinError('该视频分享未附带公开播放信息，需在服务端配置 DOUBAO_COOKIE 后解析原画', 'UPSTREAM_BLOCKED', 502);
  }
  throw new DouyinError('未从该豆包分享中提取到可下载的图片或视频', 'NOT_FOUND', 404);
}
