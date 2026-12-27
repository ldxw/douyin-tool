import { DouyinError, timeoutSignal } from './douyin.js';
import {
  BROWSER_UA, MOBILE_UA, num, toHttps, extractHttpUrls, hostMatches, followRedirects, emptyMusic,
} from './parse-utils.js';

const PPIXIA_HOSTS = ['pipix.com'];

export const isPipixiaHost = (host) => hostMatches(host, PPIXIA_HOSTS);

export function extractPipixiaUrl(text) {
  return extractHttpUrls(text).find((u) => {
    try { return isPipixiaHost(new URL(u).hostname); } catch { return false; }
  }) || '';
}

export function parsePipixiaUrl(raw) {
  try {
    const u = new URL(String(raw || ''));
    if (!isPipixiaHost(u.hostname)) return null;
    const m = u.pathname.match(/\/(?:ppx\/)?item\/(\d{6,20})/);
    const id = m ? m[1] : (u.searchParams.get('cell_id') || '');
    if (!/^\d{6,20}$/.test(id)) return null;
    return { platform: 'pipixia', type: 'video', id, url: u.toString() };
  } catch { return null; }
}

export async function resolvePipixia(text) {
  const input = String(text || '').trim();
  if (!input) throw new DouyinError('请粘贴皮皮虾分享口令或链接', 'BAD_INPUT', 400);
  if (input.length > 2000) throw new DouyinError('内容过长，请只粘贴分享口令或链接', 'BAD_INPUT', 400);

  if (/^\d{6,20}$/.test(input)) {
    return { platform: 'pipixia', type: 'video', id: input, url: `https://h5.pipix.com/ppx/item/${input}` };
  }

  const url = extractPipixiaUrl(input);
  if (!url) throw new DouyinError('没有找到皮皮虾链接，请检查是否复制完整', 'BAD_INPUT', 400);

  const direct = parsePipixiaUrl(url);
  if (direct) return direct;

  const finalUrl = await followRedirects(url, {
    domains: [...PPIXIA_HOSTS, 'snssdk.com', 'zlink.toutiao.com', 'zlinkurl.cn'],
    headers: { Referer: 'https://h5.pipix.com/' },
    maxHops: 6,
  });
  const resolved = parsePipixiaUrl(finalUrl);
  if (resolved) return resolved;
  throw new DouyinError('未能从链接中提取皮皮虾作品 ID，请复制完整作品链接重试', 'UNSUPPORTED_URL', 400);
}

function urlList(node) {
  const list = node && Array.isArray(node.url_list) ? node.url_list : [];
  return list.map((x) => toHttps(typeof x === 'string' ? x : x?.url)).filter((u) => u.startsWith('https://'));
}

function extractSsrItem(html) {
  const m = String(html || '').match(/<script[^>]*id="RENDER_DATA"[^>]*>([^<]+)<\/script>/);
  if (!m) return null;
  try {
    const rd = JSON.parse(decodeURIComponent(m[1]));
    const item = rd?.ppxItemDetail?.item;
    return item && typeof item === 'object' ? item : null;
  } catch { return null; }
}

async function fetchSsrItem(id) {
  try {
    const res = await fetch(`https://h5.pipix.com/ppx/item/${id}`, {
      headers: { 'user-agent': MOBILE_UA, Accept: 'text/html', 'accept-language': 'zh-CN,zh;q=0.9' },
      signal: timeoutSignal(10000),
    });
    if (!res.ok) { await res.body?.cancel().catch(() => {}); return null; }
    return extractSsrItem(await res.text());
  } catch { return null; }
}

async function fetchApiItem(id) {
  try {
    const api = `https://api.pipix.com/bds/cell/cell_comment/?offset=0&cell_type=1&api_version=1&cell_id=${id}&ac=wifi&channel=huawei_1319_64&aid=1319&app_name=super`;
    const res = await fetch(api, {
      headers: { 'user-agent': BROWSER_UA, Referer: 'https://www.pipix.com/' },
      signal: timeoutSignal(10000),
    });
    if (!res.ok) { await res.body?.cancel().catch(() => {}); return null; }
    const j = await res.json();
    const cc = Array.isArray(j?.data?.cell_comments) ? j.data.cell_comments : [];
    for (const c of cc) {
      const item = c?.comment_info?.item;
      if (item && typeof item === 'object') {
        const iid = item.item_id_str ? String(item.item_id_str) : '';
        if (!iid || iid === String(id)) return item;
      }
    }
    return null;
  } catch { return null; }
}

function extractImages(item) {
  const multi = Array.isArray(item?.note?.multi_image) ? item.note.multi_image : [];
  const out = [];
  for (const img of multi) {
    const urls = [...urlList(img), ...urlList({ url_list: img?.download_list })];
    if (!urls.length) continue;
    out.push({ url: urls[0], download_url: urls[urls.length - 1] || urls[0], width: num(img?.width), height: num(img?.height) });
  }
  return out;
}

function extractVideoUrls(item, extraItem) {
  const sources = [item, extraItem].filter(Boolean);
  const groups = ['video_high', 'video_download', 'video_mid', 'video_low'];
  const urls = [];
  for (const g of groups) {
    for (const it of sources) urls.push(...urlList(it?.video?.[g]));
  }
  return [...new Set(urls)];
}

function normalizeItem(item, extraItem, id) {
  const merged = item || extraItem;
  if (!merged) return null;
  const st = merged.stats || {};
  const diggFromDigg = Array.isArray(st.digg_counts)
    ? st.digg_counts.find((d) => d?.digg_type === 10)?.digg_count
    : 0;
  const author = merged.author || {};
  const v = merged.video || {};
  const w = num(v.video_width) || num(v.cover_image?.width) || 1080;
  const h = num(v.video_height) || num(v.cover_image?.height) || 1920;
  const durSec = num(v.duration || merged.duration);
  const coverUrls = urlList(v.cover_image).concat(urlList(merged.cover));
  const videoUrls = extractVideoUrls(item, extraItem);
  const images = extractImages(merged);

  const base = {
    platform: 'pipixia',
    id: String(merged.item_id_str || id),
    desc: String(merged.content || v.text || ''),
    create_time: num(merged.create_time),
    share_url: merged.share?.share_url || `https://h5.pipix.com/ppx/item/${id}`,
    author: {
      sec_uid: String(author.id_str || author.id || ''),
      uid: String(author.id_str || author.id || ''),
      nickname: author.name || '皮皮虾用户',
      unique_id: String(author.id_str || ''),
      eid: '',
      avatar: urlList(author.avatar)[0] || '',
      signature: author.signature || author.desc || '',
    },
    stats: {
      digg: num(st.like_count) || num(diggFromDigg),
      comment: num(st.comment_count),
      collect: 0,
      share: num(st.share_count),
      play: num(st.play_count || st.view_count),
    },
    cover: { url: coverUrls[0] || images[0]?.url || '', width: w, height: h },
    duration: Math.round(durSec * 1000),
    music: emptyMusic(),
    images: [],
  };

  if (videoUrls.length) {
    const qualities = videoUrls.map((url, i) => ({
      quality: i === 0 ? 'hd' : `line${i}`,
      label: i === 0 ? '高清无水印' : `线路 ${i + 1}`,
      url,
      video_id: '',
      resolution: h || 1080,
      codec: 'H.264',
      bitrate: 0,
      watermark: false,
    }));
    return {
      ...base,
      type: 'video',
      video: {
        video_id: String(v.video_id || ''),
        width: w,
        height: h,
        ratio: w && h ? `${w}:${h}` : '',
        qualities,
        default_url: qualities[0].url,
      },
    };
  }
  if (images.length) return { ...base, type: 'images', duration: 0, video: null, images };
  return null;
}

export async function getPipixiaItem(input) {
  const raw = String(input || '').trim();
  let id = '';
  if (raw.startsWith('http')) {
    id = parsePipixiaUrl(raw)?.id || (await resolvePipixia(raw)).id;
  } else if (/^\d{6,20}$/.test(raw)) {
    id = raw;
  } else {
    id = (await resolvePipixia(raw)).id;
  }

  let ssrItem = await fetchSsrItem(id);
  if (ssrItem && !extractVideoUrls(ssrItem, null).length && !extractImages(ssrItem).length) {
    const again = await fetchSsrItem(id);
    if (again) ssrItem = again;
  }
  let result = normalizeItem(ssrItem, null, id);
  if (result) return result;

  const apiItem = await fetchApiItem(id);
  result = normalizeItem(ssrItem, apiItem, id);
  if (result) return result;
  if (ssrItem) {
    const againSsr = await fetchSsrItem(id);
    result = normalizeItem(againSsr, apiItem, id);
    if (result) return result;
  }
  throw new DouyinError('皮皮虾作品解析失败，作品可能已删除或暂不可见', 'UPSTREAM_BLOCKED', 502);
}
