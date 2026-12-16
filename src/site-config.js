// Runtime site configuration. Brand, site name, domain and repository links are
// read from runtime variables so an operator can change them in the platform
// dashboard without editing code. public/index.html keeps the default brand as
// a static, SEO-friendly fallback; each runtime entry applies overrides per
// request so a variable change takes effect on the next request.
//
// Operators can either set the individual variables (SITE_NAME, SITE_URL, ...)
// or put everything into one JSON string variable, SITE_CONFIG, e.g.
//   SITE_CONFIG={"siteName":"工具站","siteUrl":"https://dk-toolc.aixlin.de","faviconUrl":"/logo.ico"}
// Individual variables win over the JSON object, and any key may be written in
// camelCase (siteName) or as its variable name (SITE_NAME).

export const DEFAULT_SITE_CONFIG = Object.freeze({
  siteName: '小窝工具箱',
  brandName: '小窝工具箱',
  brandEn: 'DK Tools',
  siteUrl: 'https://dk-toolc.aixlin.de',
  description: '小窝工具箱（dk-toolc.aixlin.de）：抖音、快手一键解析，粘贴分享口令即可查看作品与图文、评论区、账号主页、直播间，支持多画质视频、封面、音频和原图下载。游客模式，无需登录，媒体直连平台 CDN。',
  keywords: '抖音解析,快手解析,抖音去水印,快手去水印,视频下载,图文下载,直播解析,抖音弹幕,小窝工具箱',
  author: '小窝工具箱',
  upstreamRepoUrl: 'https://github.com/xhynice/douyin-tool-cloudflare',
  ogImage: 'https://dk-toolc.aixlin.de/og-cover.png',
  faviconUrl: '/favicon.svg',
  appleTouchIcon: '/favicon.svg',
  manifestUrl: '/site.webmanifest',
  logoUrl: 'https://dk-toolc.aixlin.de/favicon.svg',
  shortName: '小窝',
});

// Runtime variable name for each config key, shared by all three entries.
export const SITE_CONFIG_ENV_KEYS = Object.freeze({
  siteName: 'SITE_NAME',
  brandName: 'BRAND_NAME',
  brandEn: 'BRAND_EN',
  siteUrl: 'SITE_URL',
  description: 'SITE_DESCRIPTION',
  keywords: 'SITE_KEYWORDS',
  author: 'SITE_AUTHOR',
  upstreamRepoUrl: 'UPSTREAM_REPO_URL',
  ogImage: 'OG_IMAGE',
  faviconUrl: 'FAVICON_URL',
  appleTouchIcon: 'APPLE_TOUCH_ICON',
  manifestUrl: 'MANIFEST_URL',
  logoUrl: 'LOGO_URL',
  shortName: 'SHORT_NAME',
});

// One variable holding every site field as JSON.
export const SITE_CONFIG_JSON_ENV = 'SITE_CONFIG';

// Strip only real control characters. HTML-significant characters are kept and
// escaped at the point of use (escapeHtmlAttr for meta attributes), so the
// configured text survives intact in non-HTML outputs such as llms.txt.
const clean = (value) => String(value).trim().replace(/[\u0000-\u001f]/g, '');
const escapeHtmlAttr = (value) => String(value)
  .replace(/&/g, '&amp;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;');
const hostOf = (url) => { try { return new URL(url).host; } catch { return String(url); } };
const iconType = (url) => {
  if (/\.svg(?:[?#]|$)/i.test(url)) return 'image/svg+xml';
  if (/\.ico(?:[?#]|$)/i.test(url)) return 'image/x-icon';
  if (/\.png(?:[?#]|$)/i.test(url)) return 'image/png';
  return '';
};
const absoluteUrl = (url, base) => (/^https?:\/\//i.test(url) ? url
  : `${base}${url.startsWith('/') ? '' : '/'}${url}`);

/** Parse the SITE_CONFIG JSON variable (string or object) into a plain object. */
function parseJsonConfig(raw) {
  if (!raw) return null;
  let data = raw;
  if (typeof raw === 'string') {
    const text = raw.trim();
    if (!text) return null;
    try { data = JSON.parse(text); } catch { return null; }
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  return data;
}

/**
 * Merge runtime variables into the defaults. Later sources never override an
 * earlier source that already supplied a value, so callers pass sources from
 * highest to lowest priority. Within one source, individual variables win over
 * the SITE_CONFIG JSON object. Derived text fields follow a changed site name
 * or domain unless the operator set them explicitly.
 */
export function loadSiteConfig(...sources) {
  const list = sources.filter(Boolean);
  const explicit = Object.create(null);
  const config = { ...DEFAULT_SITE_CONFIG };
  const apply = (key, raw) => {
    if (explicit[key] || raw === undefined || raw === null) return;
    const value = clean(raw);
    if (!value) return;
    config[key] = value;
    explicit[key] = true;
  };
  for (const src of list) {
    for (const [key, envName] of Object.entries(SITE_CONFIG_ENV_KEYS)) {
      apply(key, src[envName]);
    }
    const json = parseJsonConfig(src[SITE_CONFIG_JSON_ENV]);
    if (json) {
      for (const [key, envName] of Object.entries(SITE_CONFIG_ENV_KEYS)) {
        apply(key, json[key]);
        apply(key, json[envName]);
      }
    }
  }
  config.siteUrl = config.siteUrl.replace(/\/+$/, '') || DEFAULT_SITE_CONFIG.siteUrl;
  const oldHost = hostOf(DEFAULT_SITE_CONFIG.siteUrl);
  const newHost = hostOf(config.siteUrl);
  if (!explicit.description) {
    const swap = (text, from, to) => (from && from !== to ? text.split(from).join(to) : text);
    config.description = swap(config.description, DEFAULT_SITE_CONFIG.siteName, config.siteName);
    config.description = swap(config.description, DEFAULT_SITE_CONFIG.siteUrl, config.siteUrl);
    config.description = swap(config.description, oldHost, newHost);
  }
  if (!explicit.keywords) {
    const swap = (text, from, to) => (from && from !== to ? text.split(from).join(to) : text);
    config.keywords = swap(config.keywords, DEFAULT_SITE_CONFIG.siteName, config.siteName);
  }
  if (!explicit.author) config.author = config.siteName;
  if (!explicit.brandName) config.brandName = config.siteName;
  // A changed favicon becomes the single source for every icon field, ogImage
  // included. Keep the dedicated share image only when favicon is left default.
  if (!explicit.ogImage) {
    config.ogImage = explicit.faviconUrl
      ? absoluteUrl(config.faviconUrl, config.siteUrl)
      : `${config.siteUrl}/og-cover.png`;
  }
  if (!explicit.appleTouchIcon) config.appleTouchIcon = config.faviconUrl;
  if (!explicit.logoUrl) config.logoUrl = absoluteUrl(config.faviconUrl, config.siteUrl);
  if (!explicit.shortName) {
    config.shortName = config.siteName === DEFAULT_SITE_CONFIG.siteName
      ? DEFAULT_SITE_CONFIG.shortName
      : config.siteName;
  }
  return config;
}

/** The subset exposed to the browser and to /api/site-config. */
export function publicSiteConfig(config) {
  const c = config || DEFAULT_SITE_CONFIG;
  const out = {};
  for (const key of Object.keys(DEFAULT_SITE_CONFIG)) out[key] = c[key];
  return out;
}

/**
 * Replace default brand text with the active config in a served text file.
 * Only known default strings are matched, so unrelated content is untouched.
 */
export function applySiteConfigToText(text, config) {
  if (text === null || text === undefined) return text;
  const d = DEFAULT_SITE_CONFIG;
  const c = config || d;
  let out = String(text);
  out = out.replace(`<meta name="description" content="${d.description}">`, `<meta name="description" content="${escapeHtmlAttr(c.description)}">`);
  out = out.replace(`<meta name="keywords" content="${d.keywords}">`, `<meta name="keywords" content="${escapeHtmlAttr(c.keywords)}">`);
  out = out.replace(`<meta name="author" content="${d.author}">`, `<meta name="author" content="${escapeHtmlAttr(c.author)}">`);

  // Icon links keep the static markup shape; only href (and type) follow config.
  const favType = iconType(c.faviconUrl);
  out = out.replace(
    `<link rel="icon" href="${d.faviconUrl}" type="${iconType(d.faviconUrl)}">`,
    `<link rel="icon" href="${escapeHtmlAttr(c.faviconUrl)}"${favType ? ` type="${favType}"` : ''}>`,
  );
  out = out.replace(
    `<link rel="apple-touch-icon" href="${d.appleTouchIcon}">`,
    `<link rel="apple-touch-icon" href="${escapeHtmlAttr(c.appleTouchIcon)}">`,
  );
  out = out.replace(
    `<link rel="manifest" href="${d.manifestUrl}">`,
    `<link rel="manifest" href="${escapeHtmlAttr(c.manifestUrl)}">`,
  );
  out = out.replace(`"src": "${d.faviconUrl}"`, `"src": ${JSON.stringify(c.faviconUrl)}`);
  out = out.replace(`"short_name": "${d.shortName}"`, `"short_name": ${JSON.stringify(c.shortName)}`);
  // On-page brand logo follows logoUrl (which itself defaults to faviconUrl).
  out = out.replace(
    `class="brand-logo" src="${d.logoUrl}"`,
    `class="brand-logo" src="${escapeHtmlAttr(c.logoUrl)}"`,
  );

  const swap = (from, to) => { if (from && from !== to) out = out.split(from).join(to); };
  swap(d.logoUrl, c.logoUrl);
  swap(d.ogImage, c.ogImage);
  swap(d.siteUrl, c.siteUrl);
  swap(hostOf(d.siteUrl), hostOf(c.siteUrl));
  swap(d.siteName, c.siteName);
  swap(d.brandEn, c.brandEn);
  swap(d.upstreamRepoUrl, c.upstreamRepoUrl);
  return out;
}

export const applySiteConfigToHtml = applySiteConfigToText;

const TEXT_PATHS = new Set(['/llms.txt', '/robots.txt', '/sitemap.xml', '/site.webmanifest']);

/** Inject config into HTML and text assets; pass all other responses through. */
export async function injectSiteConfig(response, config, pathname) {
  if (!response || typeof response.text !== 'function') return response;
  const type = (response.headers && response.headers.get('content-type')) || '';
  const isHtml = type.includes('text/html') || pathname === '/' || pathname.endsWith('.html');
  if (!isHtml && !TEXT_PATHS.has(pathname)) return response;
  let text;
  try { text = await response.text(); } catch { return response; }
  const out = applySiteConfigToText(text, config);
  const headers = new Headers(response.headers);
  // Brand variables must take effect on the next request; do not let a CDN or
  // browser cache keep serving the previous brand after a dashboard change.
  headers.set('cache-control', 'no-store');
  return new Response(out, { status: response.status, statusText: response.statusText, headers });
}

/**
 * Collect runtime variables from the platform env object plus global fallbacks.
 * Explicit platform sources win; globalThis covers EdgeOne site edge functions
 * where variables are injected globally, and process.env covers local dev.
 */
export function runtimeSiteConfig(...sources) {
  const fallbacks = [];
  if (typeof globalThis !== 'undefined') {
    const g = globalThis;
    fallbacks.push(g.__SITE_CONFIG_ENV__, g.env);
    if (g.process && g.process.env) fallbacks.push(g.process.env);
  }
  return loadSiteConfig(...sources.filter(Boolean), ...fallbacks.filter(Boolean));
}
