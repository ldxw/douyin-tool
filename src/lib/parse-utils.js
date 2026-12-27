import { DouyinError, timeoutSignal } from './douyin.js';

export const BROWSER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 '
  + '(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
export const MOBILE_UA = 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 '
  + '(KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36';

export const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

export const toHttps = (u) => {
  const s = String(u || '').trim();
  if (!s) return '';
  if (s.startsWith('//')) return `https:${s}`;
  return s.replace(/^http:\/\//i, 'https://');
};

export function extractHttpUrls(text) {
  const raw = String(text || '').match(/https?:\/\/[A-Za-z0-9\-._~:/?#[\]@!$&()*+,;=%]+/gi) || [];
  return raw.map((u) => u.replace(/[.,!?;:)\]}]+$/g, '')).filter(Boolean);
}

/** Match a hostname against an allowlist of domain suffixes (no evil-foo.com bypass). */
export function hostMatches(host, domains) {
  const h = String(host || '').toLowerCase();
  if (!h || h.includes(':')) return false;
  return domains.some((d) => h === d || h.endsWith(`.${d}`));
}

/**
 * Walk a short-link redirect chain manually so we never fetch an arbitrary host
 * (SSRF guard) and never follow into a login wall when stopOnLogin is set.
 */
export async function followRedirects(startUrl, { domains, headers = {}, maxHops = 6, stopOnLogin = false } = {}) {
  let current = startUrl;
  let cookie = headers.Cookie || headers.cookie || '';
  for (let hop = 0; hop < maxHops; hop++) {
    let u;
    try { u = new URL(current); } catch { throw new DouyinError('链接格式不正确', 'BAD_INPUT', 400); }
    if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new DouyinError('链接协议不支持', 'BAD_INPUT', 400);
    if (domains && !hostMatches(u.hostname, domains)) {
      // Already bounced off the platform (e.g. xiaohongshu -> rednote login).
      if (stopOnLogin) throw new DouyinError('平台跳转到了站外或登录页，当前链接受限，请复制完整作品链接重试', 'UPSTREAM_BLOCKED', 502);
      return current;
    }
    if (/login/i.test(u.pathname) && stopOnLogin) {
      throw new DouyinError('链接触发了登录限制，请使用 App 内复制的完整链接重试', 'UPSTREAM_BLOCKED', 502);
    }
    let res;
    try {
      res = await fetch(u.toString(), {
        method: 'GET',
        redirect: 'manual',
        headers: { 'user-agent': BROWSER_UA, 'accept-language': 'zh-CN,zh;q=0.9', ...headers, ...(cookie ? { cookie } : {}) },
        signal: timeoutSignal(8000),
      });
    } catch {
      return current;
    }
    const setCookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
    if (setCookies.length) {
      const merged = new Map();
      for (const part of cookie.split(';')) { const t = part.trim(); if (t) merged.set(t.split('=')[0], t); }
      for (const s of setCookies) { const t = s.split(';')[0]; merged.set(t.split('=')[0], t); }
      cookie = [...merged.values()].join('; ');
    }
    const location = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && location) {
      try { current = new URL(location, u.toString()).toString(); } catch { return current; }
      continue;
    }
    return u.toString();
  }
  return current;
}

export function decodeHtmlEntities(s) {
  return String(s || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim();
}

export function emptyMusic(overrides = {}) {
  return { title: '', author: '', url: '', cover: '', ...overrides };
}
