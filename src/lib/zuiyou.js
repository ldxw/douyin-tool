import { DouyinError, timeoutSignal } from './douyin.js';
import {
  BROWSER_UA, num, toHttps, extractHttpUrls, hostMatches, followRedirects, emptyMusic,
} from './parse-utils.js';

const ZUIYOU_HOSTS = ['izuiyou.com', 'xiaochuankeji.cn'];

export const isZuiyouHost = (host) => hostMatches(host, ZUIYOU_HOSTS);

export function extractZuiyouUrl(text) {
  return extractHttpUrls(text).find((u) => {
    try { return isZuiyouHost(new URL(u).hostname); } catch { return false; }
  }) || '';
}

export function parseZuiyouUrl(raw) {
  try {
    const u = new URL(String(raw || ''));
    if (!isZuiyouHost(u.hostname)) return null;
    const pid = u.searchParams.get('pid') || '';
    if (!/^\d{5,12}$/.test(pid)) return null;
    return { platform: 'zuiyou', type: 'video', id: pid, url: u.toString() };
  } catch { return null; }
}

export async function resolveZuiyou(text) {
  const input = String(text || '').trim();
  if (!input) throw new DouyinError('请粘贴最右分享口令或链接', 'BAD_INPUT', 400);
  if (input.length > 2000) throw new DouyinError('内容过长，请只粘贴分享口令或链接', 'BAD_INPUT', 400);

  if (/^\d{5,12}$/.test(input)) {
    return { platform: 'zuiyou', type: 'video', id: input, url: `https://izuiyou.com/?pid=${input}` };
  }

  const url = extractZuiyouUrl(input);
  if (!url) throw new DouyinError('没有找到最右链接，请检查是否复制完整', 'BAD_INPUT', 400);

  const direct = parseZuiyouUrl(url);
  if (direct) return direct;

  const finalUrl = await followRedirects(url, {
    domains: ZUIYOU_HOSTS,
    headers: { Referer: 'https://izuiyou.com/' },
    maxHops: 6,
  });
  const resolved = parseZuiyouUrl(finalUrl);
  if (resolved) return resolved;
  throw new DouyinError('未能从链接中提取最右帖子 ID，请复制带 pid 的完整分享链接重试', 'UNSUPPORTED_URL', 400);
}

function pickImg(entry) {
  const urls = entry && typeof entry.urls === 'object' && !Array.isArray(entry.urls) ? entry.urls : {};
  for (const key of ['origin', '540', '540_webp', '360', '360_webp']) {
    const node = urls[key];
    const arr = Array.isArray(node?.urls) ? node.urls : [];
    if (arr[0]) return { url: toHttps(arr[0]), width: num(node.w), height: num(node.h) };
  }
  return { url: '', width: 0, height: 0 };
}

export async function getZuiyouPost(input) {
  const raw = String(input || '').trim();
  let pid = '';
  if (raw.startsWith('http')) {
    pid = parseZuiyouUrl(raw)?.id || (await resolveZuiyou(raw)).id;
  } else if (/^\d{5,12}$/.test(raw)) {
    pid = raw;
  } else {
    pid = (await resolveZuiyou(raw)).id;
  }

  let j;
  try {
    const res = await fetch('https://share.xiaochuankeji.cn/planck/share/post/detail_h5', {
      method: 'POST',
      headers: {
        'user-agent': BROWSER_UA,
        'content-type': 'application/json',
        'accept-language': 'zh-CN,zh;q=0.9',
        Referer: 'https://izuiyou.com/',
      },
      body: JSON.stringify({ pid: Number(pid), h_av: '5.2.13.011' }),
      signal: timeoutSignal(10000),
    });
    if (!res.ok) throw new DouyinError('最右服务暂时不可用，请稍后重试', 'UPSTREAM', 502);
    j = await res.json();
  } catch (err) {
    if (err instanceof DouyinError) throw err;
    throw new DouyinError('最右接口请求失败，请稍后重试', 'UPSTREAM', 502);
  }

  const post = j?.ret === 1 ? j.data?.post : null;
  if (!post || typeof post !== 'object') {
    throw new DouyinError('最右帖子不存在、已删除或暂不可见', 'UPSTREAM_NOT_FOUND', 404);
  }

  const member = post.member || {};
  const rawImgs = Array.isArray(post.imgs) ? post.imgs : [];
  const picked = rawImgs.map(pickImg).filter((x) => x.url);
  const images = picked.map((x) => ({ url: x.url, download_url: x.url, width: x.width, height: x.height }));

  const videos = post.videos && typeof post.videos === 'object' ? post.videos : {};
  const key = String(rawImgs[0]?.id || '');
  const v = (key && videos[key]) || Object.values(videos)[0] || null;
  const videoUrl = toHttps(v?.url || '');
  const avatarArr = member?.avatar_urls?.origin?.urls || member?.avatar_urls?.aspect_low?.urls;

  const base = {
    platform: 'zuiyou',
    id: String(post.id || pid),
    desc: String(post.content || ''),
    create_time: num(post.ct),
    share_url: `https://izuiyou.com/?pid=${pid}`,
    author: {
      sec_uid: String(member.id || member._id || ''),
      uid: String(member.id || member._id || ''),
      nickname: member.name || '最右用户',
      unique_id: String(member.zyid || ''),
      eid: '',
      avatar: toHttps(Array.isArray(avatarArr) ? avatarArr[0] : ''),
      signature: member.sign || '',
    },
    stats: {
      digg: num(post.likes),
      comment: num(post.reviews),
      collect: 0,
      share: num(post.share),
      play: num(post.vd_stat?.play_cnt || post.vd_stat?.playcnt),
    },
    cover: {
      url: images[0]?.url || '',
      width: picked[0]?.width || 540,
      height: picked[0]?.height || 960,
    },
    duration: Math.round(num(v?.dur) * 1000),
    music: emptyMusic(),
    images: [],
  };

  if (videoUrl) {
    return {
      ...base,
      type: 'video',
      video: {
        video_id: '',
        width: base.cover.width,
        height: base.cover.height,
        ratio: `${base.cover.width}:${base.cover.height}`,
        qualities: [{
          quality: 'hd', label: '高清无水印', url: videoUrl, video_id: '',
          resolution: base.cover.height || 720, codec: 'H.264', bitrate: 0, watermark: false,
        }],
        default_url: videoUrl,
      },
    };
  }
  if (images.length) return { ...base, type: 'images', duration: 0, video: null, images };
  throw new DouyinError('该最右帖子没有可下载的视频或图片', 'UNSUPPORTED_URL', 400);
}
