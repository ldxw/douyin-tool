import { DouyinError, timeoutSignal } from './douyin.js';
import { BROWSER_UA, num, toHttps, extractHttpUrls, hostMatches, followRedirects, emptyMusic } from './parse-utils.js';

const NETEASE_HOSTS = ['music.163.com', '163cn.tv'];
const DESKTOP_UA = 'Mozilla/5.0 (Windows NT 10.0; WOW64) AppleWebKit/537.36 (KHTML, like Gecko) Safari/537.36 '
  + 'Chrome/91.0.4472.164 NeteaseMusicDesktop/2.10.2.200154';

export const isNeteaseHost = (host) => hostMatches(host, NETEASE_HOSTS);

export function extractNeteaseUrl(text) {
  return extractHttpUrls(text).find((u) => {
    try { return isNeteaseHost(new URL(u).hostname); } catch { return false; }
  }) || '';
}

function songIdFromUrlString(raw) {
  try {
    const u = new URL(String(raw || ''));
    if (!isNeteaseHost(u.hostname)) return '';
    const hash = u.hash || '';
    const hashQuery = hash.includes('?') ? new URLSearchParams(hash.slice(hash.indexOf('?') + 1)) : new URLSearchParams();
    const hashPath = hash.split('?')[0].replace(/^#/, '');
    const path = `${u.pathname || ''} ${hashPath}`;
    if (/playlist|mv|djradio|program/i.test(path)) return '';
    const qid = u.searchParams.get('id') || hashQuery.get('id') || '';
    if (/^\d{3,12}$/.test(qid)) return qid;
    const m = path.match(/\/song[/?](\d{3,12})/) || path.match(/\/song\/(\d{3,12})/);
    return m ? m[1] : '';
  } catch { return ''; }
}

export function parseNeteaseUrl(raw) {
  try {
    const u = new URL(String(raw || ''));
    if (!isNeteaseHost(u.hostname)) return null;
    const id = songIdFromUrlString(u.toString());
    if (!id) return null;
    return { platform: 'netease', type: 'music', id, url: `https://music.163.com/song?id=${id}` };
  } catch { return null; }
}

export async function resolveNetease(text) {
  const input = String(text || '').trim();
  if (!input) throw new DouyinError('请粘贴网易云音乐歌曲分享链接', 'BAD_INPUT', 400);
  if (input.length > 2000) throw new DouyinError('内容过长，请只粘贴分享口令或链接', 'BAD_INPUT', 400);

  if (/^\d{3,12}$/.test(input)) {
    return { platform: 'netease', type: 'music', id: input, url: `https://music.163.com/song?id=${input}` };
  }

  const url = extractNeteaseUrl(input);
  if (!url) throw new DouyinError('没有找到网易云音乐链接，请复制单曲分享链接（不是歌单链接）', 'BAD_INPUT', 400);

  const direct = parseNeteaseUrl(url);
  if (direct) return direct;

  const finalUrl = await followRedirects(url, {
    domains: NETEASE_HOSTS,
    headers: { Referer: 'https://music.163.com/' },
    maxHops: 6,
  });
  const resolved = parseNeteaseUrl(finalUrl);
  if (resolved) return resolved;
  throw new DouyinError('未能从链接中提取歌曲 ID，请确认分享的是单曲而非歌单或专辑', 'UNSUPPORTED_URL', 400);
}

async function fetchSongDetail(id) {
  const res = await fetch('https://interface3.music.163.com/api/v3/song/detail', {
    method: 'POST',
    headers: {
      'user-agent': BROWSER_UA,
      'content-type': 'application/x-www-form-urlencoded',
      Referer: 'https://music.163.com/',
    },
    body: `c=${encodeURIComponent(JSON.stringify([{ id: num(id), v: 0 }]))}`,
    signal: timeoutSignal(10000),
  });
  if (!res.ok) { await res.body?.cancel().catch(() => {}); return null; }
  const j = await res.json().catch(() => null);
  return j?.songs?.[0] || null;
}

async function fetchPlayUrl(id) {
  const endpoints = [
    { base: `https://music.163.com/api/song/enhance/player/url?ids=[${id}]&br=320000`, ua: DESKTOP_UA, cookie: 'os=pc; appver=8.9.75; MUSIC_U=;' },
    { base: `https://music.163.com/api/song/enhance/player/url?ids=[${id}]&br=128000`, ua: BROWSER_UA, cookie: '' },
  ];
  for (const ep of endpoints) {
    try {
      const res = await fetch(ep.base, {
        headers: {
          'user-agent': ep.ua,
          Referer: 'https://music.163.com/',
          ...(ep.cookie ? { Cookie: ep.cookie } : {}),
        },
        signal: timeoutSignal(10000),
      });
      if (!res.ok) { await res.body?.cancel().catch(() => {}); continue; }
      const j = await res.json().catch(() => null);
      const first = Array.isArray(j?.data) ? j.data[0] : null;
      if (first && first.code === 200 && first.url) {
        return { url: toHttps(first.url), br: num(first.br) || 320000, size: num(first.size), ext: String(first.type || 'mp3').toLowerCase() };
      }
    } catch { /* try next bitrate */ }
  }
  return null;
}

async function fetchLyric(id) {
  try {
    const res = await fetch(`https://music.163.com/api/song/lyric?id=${id}&lv=1&kv=1&tv=-1`, {
      headers: { 'user-agent': BROWSER_UA, Referer: 'https://music.163.com/' },
      signal: timeoutSignal(8000),
    });
    if (!res.ok) { await res.body?.cancel().catch(() => {}); return ''; }
    const j = await res.json().catch(() => null);
    return String(j?.lrc?.lyric || '');
  } catch { return ''; }
}

export async function getNeteaseSong(input) {
  const raw = String(input || '').trim();
  let id = '';
  if (raw.startsWith('http')) id = parseNeteaseUrl(raw)?.id || (await resolveNetease(raw)).id;
  else if (/^\d{3,12}$/.test(raw)) id = raw;
  else id = (await resolveNetease(raw)).id;

  const song = await fetchSongDetail(id);
  if (!song) throw new DouyinError('歌曲信息获取失败，请检查歌曲 ID 或链接是否正确', 'NOT_FOUND', 404);

  const artists = (Array.isArray(song.ar) ? song.ar : []).map((a) => a?.name).filter(Boolean);
  const artistText = artists.join(' / ') || '未知歌手';
  const album = song.al?.name || '';
  const cover = toHttps(song.al?.picUrl || '');
  const play = await fetchPlayUrl(id);
  if (!play?.url) {
    throw new DouyinError(`《${song.name}》暂无免费试听直链，可能为 VIP 付费或版权受限歌曲`, 'UPSTREAM_BLOCKED', 502);
  }
  const lyric = await fetchLyric(id).catch(() => '');

  return {
    platform: 'netease',
    id: String(song.id || id),
    type: 'music',
    desc: `《${song.name}》${artistText}${album ? ` · 专辑《${album}》` : ''}`,
    create_time: Math.floor(num(song.publishTime) / 1000),
    share_url: `https://music.163.com/song?id=${id}`,
    author: {
      sec_uid: '',
      uid: String(song.ar?.[0]?.id || ''),
      nickname: artistText,
      unique_id: '',
      eid: '',
      avatar: cover,
      signature: album ? `专辑：${album}` : '',
    },
    stats: { digg: 0, comment: 0, collect: 0, share: 0, play: 0 },
    cover: { url: cover, width: 640, height: 640 },
    duration: num(song.dt),
    music: {
      ...emptyMusic(),
      title: song.name,
      author: artistText,
      url: play.url,
      cover,
      ext: play.ext || 'mp3',
      bitrate: play.br,
      size: play.size,
      lyric,
    },
    video: null,
    images: [],
  };
}
