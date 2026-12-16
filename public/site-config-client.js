// Client-side runtime site config. The server injects config into HTML on the
// Worker entries, but EdgeOne Pages static hosting serves index.html directly,
// so the browser fetches /api/site-config and applies the same values to the
// DOM. Defaults mirror src/site-config.js so the page stays sensible before the
// request resolves.

export const DEFAULT_CLIENT_SITE_CONFIG = Object.freeze({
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

export const SITE_CONFIG_KEYS = Object.freeze(Object.keys(DEFAULT_CLIENT_SITE_CONFIG));

/** Copy non-empty string values from `incoming` over `base` in place. */
export function mergeSiteConfig(base, incoming) {
  if (!incoming || typeof incoming !== 'object') return base;
  for (const key of SITE_CONFIG_KEYS) {
    const value = incoming[key];
    if (typeof value === 'string' && value) base[key] = value;
  }
  return base;
}

const iconType = (url) => {
  if (/\.svg(?:[?#]|$)/i.test(url)) return 'image/svg+xml';
  if (/\.ico(?:[?#]|$)/i.test(url)) return 'image/x-icon';
  if (/\.png(?:[?#]|$)/i.test(url)) return 'image/png';
  return '';
};
const absoluteUrl = (url, base) => (/^https?:\/\//i.test(url) ? url
  : `${base}${url.startsWith('/') ? '' : '/'}${url}`);

/** Normalize a config object and derive fields that depend on others. */
export function normalizeSiteConfig(input) {
  const cfg = { ...DEFAULT_CLIENT_SITE_CONFIG };
  const explicit = new Set();
  if (input && typeof input === 'object') {
    for (const key of SITE_CONFIG_KEYS) {
      const value = input[key];
      if (typeof value === 'string' && value) {
        cfg[key] = value;
        explicit.add(key);
      }
    }
  }
  cfg.siteUrl = cfg.siteUrl.replace(/\/+$/, '') || DEFAULT_CLIENT_SITE_CONFIG.siteUrl;
  if (!explicit.has('brandName')) cfg.brandName = cfg.siteName;
  if (!explicit.has('author')) cfg.author = cfg.siteName;
  // A changed favicon becomes the single source for every icon field, ogImage
  // included. Keep the dedicated share image only when favicon is left default.
  if (!explicit.has('ogImage')) {
    cfg.ogImage = explicit.has('faviconUrl')
      ? absoluteUrl(cfg.faviconUrl, cfg.siteUrl)
      : `${cfg.siteUrl}/og-cover.png`;
  }
  if (!explicit.has('appleTouchIcon')) cfg.appleTouchIcon = cfg.faviconUrl;
  if (!explicit.has('logoUrl')) cfg.logoUrl = absoluteUrl(cfg.faviconUrl, cfg.siteUrl);
  if (!explicit.has('shortName')) {
    cfg.shortName = cfg.siteName === DEFAULT_CLIENT_SITE_CONFIG.siteName
      ? DEFAULT_CLIENT_SITE_CONFIG.shortName
      : cfg.siteName;
  }
  return cfg;
}

export function siteHost(url) {
  try { return new URL(url).host; } catch { return String(url); }
}

/**
 * Replace the default brand strings inside a parsed JSON-LD value. Only known
 * default strings are matched, so unrelated content is untouched.
 */
export function replaceConfigStrings(value, config) {
  const d = DEFAULT_CLIENT_SITE_CONFIG;
  const c = normalizeSiteConfig(config);
  const pairs = [
    [d.logoUrl, c.logoUrl],
    [d.ogImage, c.ogImage],
    [d.siteUrl, c.siteUrl],
    [siteHost(d.siteUrl), siteHost(c.siteUrl)],
    [d.siteName, c.siteName],
    [d.brandEn, c.brandEn],
    [d.upstreamRepoUrl, c.upstreamRepoUrl],
  ];
  const walk = (node) => {
    if (typeof node === 'string') {
      let out = node;
      for (const [from, to] of pairs) if (from && from !== to) out = out.split(from).join(to);
      return out;
    }
    if (Array.isArray(node)) return node.map(walk);
    if (node && typeof node === 'object') {
      const res = {};
      for (const [k, v] of Object.entries(node)) res[k] = walk(v);
      return res;
    }
    return node;
  };
  return walk(value);
}

const setMeta = (doc, selector, value) => {
  const el = doc.querySelector(selector);
  if (el && value) el.setAttribute('content', value);
};

/**
 * Apply runtime config to the static document: meta tags, canonical, brand
 * text, FAQ summary, footer links, icons and JSON-LD. Uses textContent /
 * setAttribute so configured values are never parsed as HTML.
 */
export function applySiteConfigToDocument(doc, config) {
  const c = normalizeSiteConfig(config);
  const host = siteHost(c.siteUrl);
  const home = `${c.siteUrl}/`;
  const pageTitle = `${c.siteName}｜抖音 / 快手一键解析`;
  setMeta(doc, 'meta[name="description"]', c.description);
  setMeta(doc, 'meta[name="keywords"]', c.keywords);
  setMeta(doc, 'meta[name="author"]', c.author);
  setMeta(doc, 'meta[property="og:site_name"]', c.siteName);
  setMeta(doc, 'meta[property="og:title"]', pageTitle);
  setMeta(doc, 'meta[property="og:url"]', home);
  setMeta(doc, 'meta[property="og:image"]', c.ogImage);
  setMeta(doc, 'meta[property="og:image:alt"]', `${c.siteName}：抖音 / 快手一键解析`);
  setMeta(doc, 'meta[name="twitter:title"]', pageTitle);
  setMeta(doc, 'meta[name="twitter:image"]', c.ogImage);

  const canonical = doc.querySelector('link[rel="canonical"]');
  if (canonical) canonical.setAttribute('href', home);

  const icon = doc.querySelector('link[rel="icon"]');
  if (icon) {
    icon.setAttribute('href', c.faviconUrl);
    const type = iconType(c.faviconUrl);
    if (type) icon.setAttribute('type', type);
    else icon.removeAttribute('type');
  }
  const appleIcon = doc.querySelector('link[rel="apple-touch-icon"]');
  if (appleIcon) appleIcon.setAttribute('href', c.appleTouchIcon);
  const manifest = doc.querySelector('link[rel="manifest"]');
  if (manifest) manifest.setAttribute('href', c.manifestUrl);
  const brandLogo = doc.querySelector('.brand-logo');
  if (brandLogo) brandLogo.setAttribute('src', c.logoUrl);

  const brandText = doc.querySelector('.brand-text');
  if (brandText) {
    brandText.textContent = c.brandName;
    if (typeof doc.createElement === 'function') {
      const em = doc.createElement('em');
      em.textContent = c.brandEn;
      brandText.appendChild(em);
    }
  }
  const brand = doc.querySelector('.brand');
  if (brand) brand.setAttribute('aria-label', `${c.brandName}首页`);

  const eyebrow = doc.querySelector('.about-eyebrow');
  if (eyebrow) eyebrow.textContent = `${c.siteName} · ${host}`;

  const faq = doc.querySelector('#faq-login-summary');
  if (faq) faq.textContent = `${c.siteName}需要登录或付费吗？`;

  const footerBrand = doc.querySelector('#footer-brand');
  if (footerBrand) footerBrand.textContent = c.siteName;
  const footerLink = doc.querySelector('#footer-site-link');
  if (footerLink) {
    footerLink.textContent = host;
    footerLink.setAttribute('href', home);
  }
  const upstreamLink = doc.querySelector('#upstream-link');
  if (upstreamLink) upstreamLink.setAttribute('href', c.upstreamRepoUrl);

  const ld = doc.querySelector('#ld-json');
  if (ld && typeof ld.textContent === 'string') {
    try {
      const parsed = JSON.parse(ld.textContent);
      if (parsed && Array.isArray(parsed['@graph'])) {
        for (const node of parsed['@graph']) {
          if (node?.['@type'] === 'Organization' && node.logo) node.logo = c.logoUrl;
        }
      }
      ld.textContent = JSON.stringify(replaceConfigStrings(parsed, c));
    } catch { /* keep static JSON-LD */ }
  }
  return c;
}
