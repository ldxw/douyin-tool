// Runtime site configuration. Brand, site name, domain and repository links are
// read from runtime variables so an operator can change them in the platform
// dashboard without editing code. public/index.html keeps the default brand as
// a static, SEO-friendly fallback; each runtime entry applies overrides per
// request so a variable change takes effect on the next request.

export const DEFAULT_SITE_CONFIG = Object.freeze({
  siteName: '小黄鸭工具站',
  brandName: '小黄鸭工具站',
  brandEn: 'Duck Tools',
  siteUrl: 'https://dytool.cc.cd',
  description: '小黄鸭工具站（dytool.cc.cd）：抖音、快手一键解析，粘贴分享口令即可查看作品与图文、评论区、账号主页、直播间，支持多画质视频、封面、音频和原图下载。游客模式，无需登录，媒体直连平台 CDN。',
  keywords: '抖音解析,快手解析,抖音去水印,快手去水印,视频下载,图文下载,直播解析,抖音弹幕,小黄鸭工具站',
  author: '小黄鸭工具站',
  repoUrl: 'https://github.com/ldxw/douyin-tool',
  upstreamRepoUrl: 'https://github.com/xhynice/douyin-tool-cloudflare',
  ogImage: 'https://dytool.cc.cd/og-cover.png',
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
  repoUrl: 'REPO_URL',
  upstreamRepoUrl: 'UPSTREAM_REPO_URL',
  ogImage: 'OG_IMAGE',
});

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

/**
 * Merge runtime variables into the defaults. Later sources never override an
 * earlier source that already supplied a value, so callers pass sources from
 * highest to lowest priority. Derived text fields follow a changed site name
 * or domain unless the operator set them explicitly.
 */
export function loadSiteConfig(...sources) {
  const list = sources.filter(Boolean);
  const explicit = Object.create(null);
  const config = { ...DEFAULT_SITE_CONFIG };
  for (const [key, envName] of Object.entries(SITE_CONFIG_ENV_KEYS)) {
    for (const src of list) {
      const raw = src && src[envName];
      if (raw === undefined || raw === null) continue;
      const value = clean(raw);
      if (!value) continue;
      config[key] = value;
      explicit[key] = true;
      break;
    }
  }
  config.siteUrl = config.siteUrl.replace(/\/+$/, '') || DEFAULT_SITE_CONFIG.siteUrl;
  const oldHost = hostOf(DEFAULT_SITE_CONFIG.siteUrl);
  const newHost = hostOf(config.siteUrl);
  if (!explicit.description) {
    config.description = config.description
      .split(DEFAULT_SITE_CONFIG.siteName).join(config.siteName)
      .split(DEFAULT_SITE_CONFIG.siteUrl).join(config.siteUrl)
      .split(oldHost).join(newHost);
  }
  if (!explicit.keywords) {
    config.keywords = config.keywords.split(DEFAULT_SITE_CONFIG.siteName).join(config.siteName);
  }
  if (!explicit.author) config.author = config.siteName;
  if (!explicit.brandName) config.brandName = config.siteName;
  if (!explicit.ogImage) config.ogImage = `${config.siteUrl}/og-cover.png`;
  return config;
}

/** The subset exposed to the browser and to /api/site-config. */
export function publicSiteConfig(config) {
  const c = config || DEFAULT_SITE_CONFIG;
  return {
    siteName: c.siteName,
    brandName: c.brandName,
    brandEn: c.brandEn,
    siteUrl: c.siteUrl,
    description: c.description,
    keywords: c.keywords,
    author: c.author,
    repoUrl: c.repoUrl,
    upstreamRepoUrl: c.upstreamRepoUrl,
    ogImage: c.ogImage,
  };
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
  out = out.split(d.ogImage).join(c.ogImage);
  out = out.split(d.siteUrl).join(c.siteUrl);
  const oldHost = hostOf(d.siteUrl);
  const newHost = hostOf(c.siteUrl);
  if (oldHost !== newHost) out = out.split(oldHost).join(newHost);
  out = out.split(d.siteName).join(c.siteName);
  out = out.split(d.brandEn).join(c.brandEn);
  out = out.split(d.repoUrl).join(c.repoUrl);
  out = out.split(d.upstreamRepoUrl).join(c.upstreamRepoUrl);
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
