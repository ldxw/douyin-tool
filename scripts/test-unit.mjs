// Offline unit tests for the pure helpers (no network, no Worker needed).
// node --test scripts/test-unit.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  isKuaishouHost, extractKuaishouUrl, parseKuaishouUrl, toKuaishouPage, kuaishouAtlasImages,
} from '../src/lib/kuaishou.js';
import {
  loadSiteConfig, publicSiteConfig, applySiteConfigToText, injectSiteConfig,
  DEFAULT_SITE_CONFIG, SITE_CONFIG_ENV_KEYS, SITE_CONFIG_JSON_ENV,
} from '../src/site-config.js';
import {
  DEFAULT_CLIENT_SITE_CONFIG, mergeSiteConfig, normalizeSiteConfig, siteHost,
  replaceConfigStrings, applySiteConfigToDocument,
} from '../public/site-config-client.js';
import { normalizeHotList } from '../src/lib/hot.js';
import { pickTopicVideoId, HOT_PAGE_SHELL_BYTES, normalizeAweme, parseDouyinUrl } from '../src/lib/douyin.js';
import { isBilibiliHost, extractBilibiliUrl, parseBilibiliUrl } from '../src/lib/bilibili.js';
import { isXiaohongshuHost, extractXiaohongshuUrl, parseXiaohongshuUrl } from '../src/lib/xiaohongshu.js';
import { isWeiboHost, extractWeiboUrl, parseWeiboUrl } from '../src/lib/weibo.js';
import { isXiguaHost, extractXiguaUrl, parseXiguaUrl, extractXiguaId } from '../src/lib/toutiao.js';
import { isPipigxHost, extractPipigxUrl, parsePipigxUrl, buildPipigxQualities } from '../src/lib/pipigx.js';
import { isPipixiaHost, extractPipixiaUrl, parsePipixiaUrl } from '../src/lib/pipixia.js';
import { isZuiyouHost, extractZuiyouUrl, parseZuiyouUrl } from '../src/lib/zuiyou.js';
import { isJimengHost, extractJimengUrl, parseJimengUrl } from '../src/lib/jimeng.js';
import {
  isDoubaoHost, extractDoubaoUrl, parseDoubaoUrl, decodeDoubaoMainUrl, isDoubaoWatermarkUrl,
} from '../src/lib/doubao.js';
import { isNeteaseHost, extractNeteaseUrl, parseNeteaseUrl } from '../src/lib/netease.js';

test('new platform host whitelists reject lookalike domains', () => {
  for (const host of ['www.bilibili.com', 'b23.tv', 'api.bilibili.com']) assert.equal(isBilibiliHost(host), true, host);
  for (const host of ['evil-bilibili.com', 'bilibili.com.evil.dev', 'b23.tv.evil.com', '']) assert.equal(isBilibiliHost(host), false, host);

  for (const host of ['www.xiaohongshu.com', 'xhslink.com', 'www.xhslink.com']) assert.equal(isXiaohongshuHost(host), true, host);
  for (const host of ['evil-xiaohongshu.com', 'xiaohongshu.com.evil.dev', 'xhscdn.com']) assert.equal(isXiaohongshuHost(host), false, host);

  for (const host of ['weibo.com', 'm.weibo.cn', 't.cn', 'video.weibo.com']) assert.equal(isWeiboHost(host), true, host);
  for (const host of ['evil-weibo.com', 'weibo.com.evil.dev', 'sinaimg.cn']) assert.equal(isWeiboHost(host), false, host);

  for (const host of ['www.ixigua.com', 'ixigua.com', 'www.toutiao.com', 'm.toutiao.com']) assert.equal(isXiguaHost(host), true, host);
  for (const host of ['evil-ixigua.com', 'toutiao.com.evil.dev', 'pstatp.com']) assert.equal(isXiguaHost(host), false, host);

  for (const host of ['h5.pipigx.com', 'pipigx.com', 'h5.ippzone.com', 'ippzone.com']) assert.equal(isPipigxHost(host), true, host);
  for (const host of ['evil-pipigx.com', 'pipigx.com.evil.dev', 'szsttkj.com', '']) assert.equal(isPipigxHost(host), false, host);

  for (const host of ['h5.pipix.com', 'pipix.com', 'api.pipix.com', 'www.pipix.com']) assert.equal(isPipixiaHost(host), true, host);
  for (const host of ['evil-pipix.com', 'pipix.com.evil.dev', 'ppxvod.com']) assert.equal(isPipixiaHost(host), false, host);

  for (const host of ['izuiyou.com', 'www.izuiyou.com', 'share.xiaochuankeji.cn', 'xiaochuankeji.cn']) assert.equal(isZuiyouHost(host), true, host);
  for (const host of ['evil-izuiyou.com', 'izuiyou.com.evil.dev', 'evil-xiaochuankeji.cn']) assert.equal(isZuiyouHost(host), false, host);
});

test('new platform extractors strip surrounding share text and punctuation', () => {
  assert.equal(extractBilibiliUrl('【视频】 https://www.bilibili.com/video/BV1xx411c7mD?p=1。快来三连'), 'https://www.bilibili.com/video/BV1xx411c7mD?p=1');
  assert.equal(extractBilibiliUrl('复制到浏览器 https://b23.tv/AbCdEf！'), 'https://b23.tv/AbCdEf');
  assert.equal(extractBilibiliUrl('https://www.douyin.com/video/123'), '');

  assert.equal(extractXiaohongshuUrl('看看这篇 https://xhslink.com/a/AbCdEf。'), 'https://xhslink.com/a/AbCdEf');
  assert.equal(extractXiaohongshuUrl('https://evil-xiaohongshu.com/explore/65a1b2c3d4e5f60718293a4b'), '');

  assert.equal(extractWeiboUrl('分享微博 https://weibo.com/1234567890/AbcdEf123 ），快看'), 'https://weibo.com/1234567890/AbcdEf123');
  assert.equal(extractWeiboUrl('https://t.cn/A6abcdEF。'), 'https://t.cn/A6abcdEF');

  assert.equal(extractXiguaUrl('【西瓜视频】 https://v.ixigua.com/abc123/ 复制打开'), 'https://v.ixigua.com/abc123/');
  assert.equal(extractXiguaUrl('https://www.toutiao.com/video/7351234567890123456/，'), 'https://www.toutiao.com/video/7351234567890123456/');
});

test('parseBilibiliUrl handles BV, av, page and rejects non-video hosts', () => {
  const bv = parseBilibiliUrl('https://www.bilibili.com/video/BV1xx411c7mD?p=3');
  assert.equal(bv?.platform, 'bilibili');
  assert.equal(bv?.id, 'BV1xx411c7mD');
  assert.equal(bv?.page, 3);
  const av = parseBilibiliUrl('https://www.bilibili.com/video/av170001');
  assert.equal(av?.id, 'av170001');
  assert.equal(parseBilibiliUrl('https://www.bilibili.com/video/av170001?aid=99')?.id, 'av170001');
  assert.equal(parseBilibiliUrl('https://space.bilibili.com/123456')?.id, undefined);
  assert.equal(parseBilibiliUrl('https://evil-bilibili.com/video/BV1xx411c7mD'), null);
});

test('parseXiaohongshuUrl handles explore and discovery paths', () => {
  const id = '65a1b2c3d4e5f60718293a4b';
  for (const prefix of ['https://www.xiaohongshu.com/explore/', 'https://www.xiaohongshu.com/discovery/item/', 'https://www.xiaohongshu.com/item/']) {
    const p = parseXiaohongshuUrl(`${prefix}${id}?xsec_token=abc`);
    assert.equal(p?.platform, 'xiaohongshu');
    assert.equal(p?.id, id);
    assert.ok(p.url.includes('xsec_token=abc'));
  }
  assert.equal(parseXiaohongshuUrl('https://www.xiaohongshu.com/user/profile/abc123'), null);
  assert.equal(parseXiaohongshuUrl('https://xhslink.com/a/AbCdEf'), null);
});

test('parseWeiboUrl handles fid, mid and bid forms', () => {
  assert.equal(parseWeiboUrl('https://weibo.com/tv/show/1034:5101234567890123')?.id, 'fid:1034:5101234567890123');
  assert.equal(parseWeiboUrl('https://weibo.com/status/5101234567890123')?.id, 'mid:5101234567890123');
  assert.equal(parseWeiboUrl('https://m.weibo.cn/status/5101234567890123')?.id, 'mid:5101234567890123');
  assert.equal(parseWeiboUrl('https://weibo.com/1234567890/AbcdEf123')?.id, 'AbcdEf123');
  assert.equal(parseWeiboUrl('https://weibo.com/login.php')?.id, undefined);
  assert.equal(parseWeiboUrl('https://evil-weibo.com/1234567890/AbcdEf123'), null);
});

test('parseXiguaUrl and extractXiguaId handle xigua and toutiao URLs', () => {
  const id = '7351234567890123456';
  for (const u of [`https://www.ixigua.com/${id}`, `https://www.toutiao.com/video/${id}/`, `https://www.toutiao.com/article/${id}/`]) {
    const p = parseXiguaUrl(u);
    assert.equal(p?.platform, 'xigua');
    assert.equal(p?.id, id);
  }
  assert.equal(extractXiguaId(`https://www.toutiao.com/group/${id}/?group_id=${id}`), id);
  assert.equal(parseXiguaUrl('https://www.ixigua.com/123'), null);
  assert.equal(parseXiguaUrl('https://evil-ixigua.com/7351234567890123456'), null);
});

test('pipigx / pipixia / zuiyou extractors and URL parsers', () => {
  assert.equal(extractPipigxUrl('皮皮搞笑 https://h5.pipigx.com/pp/post/905853439414?pid=905853439414&mid=83774292 复制打开'), 'https://h5.pipigx.com/pp/post/905853439414?pid=905853439414&mid=83774292');
  assert.equal(extractPipigxUrl('https://evil-pipigx.com/pp/post/905853439414'), '');
  const ppgx = parsePipigxUrl('https://h5.pipigx.com/pp/post/905853439414?pid=905853439414&mid=83774292');
  assert.equal(ppgx?.platform, 'pipigx');
  assert.equal(ppgx?.id, '905853439414');
  assert.equal(ppgx?.mid, '83774292');
  assert.equal(parsePipigxUrl('https://h5.ippzone.com/pp/post/710734416345')?.id, '710734416345');
  assert.equal(parsePipigxUrl('https://h5.pipigx.com/pp/user/123456'), null);
  assert.equal(parsePipigxUrl('https://pipigx.com.evil.dev/pp/post/905853439414'), null);

  const qs = buildPipigxQualities({
    urlsrc: 'http://video03.szsttkj.com/zyvqwz/a',
    qualities: [{ resolution: 540, urls: [
      { url: 'http://video03.szsttkj.com/zyvqwz/a' },
      { url: 'http://video01.szsttkj.com/zyvqwz/a' },
      { url: 'http://xlal-ppvideo.szsttkj.com/zyvqwz/a' },
    ] }],
  });
  assert.equal(qs.length, 2);
  assert.equal(qs[0].url, 'https://xlal-ppvideo.szsttkj.com/zyvqwz/a');

  assert.equal(extractPipixiaUrl('【皮皮虾】https://h5.pipix.com/ppx/item/6863294377570081027。快看'), 'https://h5.pipix.com/ppx/item/6863294377570081027');
  assert.equal(parsePipixiaUrl('https://h5.pipix.com/item/6863294377570081027?app_id=1319')?.id, '6863294377570081027');
  assert.equal(parsePipixiaUrl('https://www.pipix.com/item/6863294377570081027?cell_id=6863294377570081027')?.id, '6863294377570081027');
  assert.equal(parsePipixiaUrl('https://h5.pipix.com/feed/?cell_id=7135817857069226240')?.id, '7135817857069226240');
  assert.equal(parsePipixiaUrl('https://h5.pipix.com/s/BfLeC6Y/'), null);
  assert.equal(parsePipixiaUrl('https://evil-pipix.com/ppx/item/6863294377570081027'), null);

  assert.equal(extractZuiyouUrl('最右 https://www.izuiyou.com/redirect?pid=429416804，'), 'https://www.izuiyou.com/redirect?pid=429416804');
  assert.equal(parseZuiyouUrl('https://izuiyou.com/?pid=429416804')?.id, '429416804');
  assert.equal(parseZuiyouUrl('https://www.izuiyou.com/redirect?pid=429361045')?.platform, 'zuiyou');
  assert.equal(parseZuiyouUrl('https://izuiyou.com/?pid=abc'), null);
  assert.equal(parseZuiyouUrl('https://evil-izuiyou.com/?pid=429416804'), null);
});

test('host whitelist accepts only kuaishou properties', () => {
  for (const host of ['v.kuaishou.com', 'c.kuaishou.com', 'www.kuaishou.com', 'v.m.chenzhongtech.com', 'm.gifshow.com']) {
    assert.equal(isKuaishouHost(host), true, host);
  }
  for (const host of ['evil-kuaishou.com', 'kuaishou.com.evil.dev', 'douyin.com', '']) {
    assert.equal(isKuaishouHost(host), false, host);
  }
});

test('extractKuaishouUrl pulls the link out of a share message', () => {
  const text = 'https://v.kuaishou.com/Jni2pYcb 看了这么多快手，还是「小笼包^」最好玩了！ 复制此消息，打开【快手】直接观看！';
  assert.equal(extractKuaishouUrl(text), 'https://v.kuaishou.com/Jni2pYcb');

  // Trailing Chinese punctuation must not end up in the URL.
  assert.equal(extractKuaishouUrl('看这个 https://v.kuaishou.com/JTSDAPUX。'), 'https://v.kuaishou.com/JTSDAPUX');
  assert.equal(extractKuaishouUrl('https://www.douyin.com/video/123'), '');
  assert.equal(extractKuaishouUrl(''), '');
});

test('parseKuaishouUrl recognises every page shape', () => {
  const cases = [
    ['https://c.kuaishou.com/fw/photo/3xmy6jghjywn8dq', 'video', '3xmy6jghjywn8dq'],
    ['https://www.kuaishou.com/short-video/3xmy6jghjywn8dq', 'video', '3xmy6jghjywn8dq'],
    ['https://c.kuaishou.com/fw/user/iiiuu34666999', 'user', 'iiiuu34666999'],
    ['https://c.kuaishou.com/profile/3xxidyrxz7dypqs', 'user', '3xxidyrxz7dypqs'],
    ['https://c.kuaishou.com/fw/live/o4131025h', 'live', 'o4131025h'],
  ];
  for (const [url, type, id] of cases) {
    const parsed = parseKuaishouUrl(url);
    assert.equal(parsed?.type, type, url);
    assert.equal(parsed?.id, id, url);
    assert.equal(parsed?.platform, 'kuaishou', url);
  }
  assert.equal(parseKuaishouUrl('https://example.com/fw/photo/abc123'), null);
  assert.equal(parseKuaishouUrl('not a url'), null);
});

test('toKuaishouPage pins pages to a host Cloudflare can reach', () => {
  assert.equal(toKuaishouPage('https://www.kuaishou.com/short-video/3xmy6jghjywn8dq'), 'https://c.kuaishou.com/fw/photo/3xmy6jghjywn8dq');
  // Profile / live pages keep their signed query, only the host is rewritten.
  assert.equal(
    toKuaishouPage('https://www.kuaishou.com/fw/user/iiiuu34666999?shareToken=abc'),
    'https://c.kuaishou.com/fw/user/iiiuu34666999?shareToken=abc',
  );
  assert.equal(toKuaishouPage('https://example.com/x'), '');
});

test('loadSiteConfig respects priority and derives dependant fields', () => {
  const high = { SITE_NAME: '测试工具站', SITE_URL: 'https://example.com/' };
  const low = { SITE_NAME: '低优先级', SITE_URL: 'https://low.example.com' };
  const cfg = loadSiteConfig(high, low);
  assert.equal(cfg.siteName, '测试工具站');
  assert.equal(cfg.siteUrl, 'https://example.com');
  // Derived fields follow a changed name/domain when not explicitly set.
  assert.equal(cfg.brandName, '测试工具站');
  assert.equal(cfg.author, '测试工具站');
  assert.ok(cfg.description.includes('测试工具站'));
  assert.ok(!cfg.description.includes(siteHost(DEFAULT_SITE_CONFIG.siteUrl)));
  assert.equal(cfg.ogImage, 'https://example.com/og-cover.png');
});

test('loadSiteConfig keeps explicit fields and ignores blank/control values', () => {
  const cfg = loadSiteConfig({
    SITE_NAME: '  新站  ',
    SITE_URL: '  https://new.example.com  ',
    DESCRIPTION: 'ignored key',
    SITE_DESCRIPTION: '自定义描述<script>',
    SITE_AUTHOR: '   ',
  });
  assert.equal(cfg.siteName, '新站');
  assert.equal(cfg.siteUrl, 'https://new.example.com');
  // Control characters are stripped; HTML-significant text is kept and escaped
  // later by escapeHtmlAttr when written into a meta attribute.
  assert.equal(cfg.description, '自定义描述<script>');
  // Blank author falls back to the derived site name.
  assert.equal(cfg.author, '新站');
  // A lower-priority explicit brand must not be overwritten by derivation.
  const withBrand = loadSiteConfig({ BRAND_NAME: '品牌甲' }, { SITE_NAME: '站点乙' });
  assert.equal(withBrand.brandName, '品牌甲');
});

test('publicSiteConfig exposes a stable shape and falls back to defaults', () => {
  const pub = publicSiteConfig(loadSiteConfig());
  for (const key of Object.keys(DEFAULT_SITE_CONFIG)) assert.equal(key in pub, true, key);
  assert.deepEqual(publicSiteConfig(), publicSiteConfig(DEFAULT_SITE_CONFIG));
});

test('applySiteConfigToText escapes meta attributes and replaces brand/url', () => {
  const html = `<title>${DEFAULT_SITE_CONFIG.siteName}</title>`
    + '<meta name="description" content="' + DEFAULT_SITE_CONFIG.description + '">'
    + `<meta name="author" content="${DEFAULT_SITE_CONFIG.author}">`
    + `<a href="${DEFAULT_SITE_CONFIG.siteUrl}/">${DEFAULT_SITE_CONFIG.siteUrl}/</a>`;
  const out = applySiteConfigToText(html, loadSiteConfig({
    SITE_NAME: 'A"B站',
    SITE_URL: 'https://a.example.com',
    SITE_DESCRIPTION: 'x"><script>alert(1)</script>',
  }));
  assert.ok(out.includes('<title>A"B站</title>'));
  assert.ok(out.includes('content="x&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;"'));
  assert.ok(!out.includes(siteHost(DEFAULT_SITE_CONFIG.siteUrl)));
  assert.ok(out.includes('https://a.example.com'));
});

test('injectSiteConfig only rewrites html/text paths and sets no-store', async () => {
  const makeRes = (contentType) => new Response(`<title>${DEFAULT_SITE_CONFIG.siteName}</title>`, {
    headers: { 'content-type': contentType },
  });
  const html = await injectSiteConfig(makeRes('text/html; charset=utf-8'), loadSiteConfig({ SITE_NAME: '新品牌' }), '/');
  assert.equal(html.headers.get('cache-control'), 'no-store');
  assert.ok((await html.text()).includes('新品牌'));

  const jsonRes = new Response('{"x":1}', { headers: { 'content-type': 'application/json' } });
  const untouched = await injectSiteConfig(jsonRes, loadSiteConfig({ SITE_NAME: '新品牌' }), '/api/x');
  assert.equal(untouched.headers.get('cache-control'), null);
  assert.equal(await untouched.text(), '{"x":1}');
});

test('client config defaults mirror the server defaults', () => {
  const server = publicSiteConfig(loadSiteConfig());
  for (const key of Object.keys(DEFAULT_CLIENT_SITE_CONFIG)) {
    assert.equal(DEFAULT_CLIENT_SITE_CONFIG[key], server[key], key);
  }
});

test('mergeSiteConfig copies only non-empty strings', () => {
  const base = { ...DEFAULT_CLIENT_SITE_CONFIG };
  mergeSiteConfig(base, { siteName: '新站', brandName: '', brandEn: 42, siteUrl: null });
  assert.equal(base.siteName, '新站');
  assert.equal(base.brandName, DEFAULT_CLIENT_SITE_CONFIG.brandName);
  assert.equal(base.brandEn, DEFAULT_CLIENT_SITE_CONFIG.brandEn);
  assert.equal(base.siteUrl, DEFAULT_CLIENT_SITE_CONFIG.siteUrl);
  assert.equal(mergeSiteConfig(base, null), base);
});

test('normalizeSiteConfig trims trailing slash and derives ogImage', () => {
  const cfg = normalizeSiteConfig({ siteName: '测试站', siteUrl: 'https://x.example.com///', brandName: '', author: '' });
  assert.equal(cfg.siteUrl, 'https://x.example.com');
  assert.equal(cfg.brandName, '测试站');
  assert.equal(cfg.author, '测试站');
  assert.equal(cfg.ogImage, 'https://x.example.com/og-cover.png');
  assert.equal(siteHost('https://x.example.com/'), 'x.example.com');
  const custom = normalizeSiteConfig({ siteUrl: 'https://y.example.com' });
  assert.equal(custom.ogImage, 'https://y.example.com/og-cover.png');
  const explicitBrand = normalizeSiteConfig({ siteName: '站点乙', brandName: '品牌甲' });
  assert.equal(explicitBrand.brandName, '品牌甲');
  assert.equal(explicitBrand.author, '站点乙');
});

test('replaceConfigStrings swaps default brand strings inside JSON-LD', () => {
  const json = {
    '@id': `${DEFAULT_CLIENT_SITE_CONFIG.siteUrl}/#website`,
    url: `${DEFAULT_CLIENT_SITE_CONFIG.siteUrl}/`,
    name: DEFAULT_CLIENT_SITE_CONFIG.siteName,
    alternateName: [DEFAULT_CLIENT_SITE_CONFIG.brandEn, 'demo-alias'],
    upstream: 'https://github.com/xhynice/douyin-tool-cloudflare',
  };
  const out = replaceConfigStrings(json, {
    siteName: '新工具站', brandEn: 'New Tools', siteUrl: 'https://new.example.com',
    upstreamRepoUrl: 'https://github.com/me/new-upstream',
  });
  assert.equal(out['@id'], 'https://new.example.com/#website');
  assert.equal(out.url, 'https://new.example.com/');
  assert.equal(out.name, '新工具站');
  assert.equal(out.alternateName[0], 'New Tools');
  assert.equal(out.alternateName[1], 'demo-alias');
  assert.equal(out.upstream, 'https://github.com/me/new-upstream');
  // Original object is not mutated.
  assert.equal(json.name, DEFAULT_CLIENT_SITE_CONFIG.siteName);
});
test('loadSiteConfig reads the unified SITE_CONFIG JSON variable', () => {
  const cfg = loadSiteConfig({
    [SITE_CONFIG_JSON_ENV]: JSON.stringify({
      siteName: '统一站', siteUrl: 'https://one.example.com/', faviconUrl: '/logo.ico',
      appleTouchIcon: '/touch.png', shortName: '统', BRAND_EN: 'Uni Tools',
      SITE_AUTHOR: '统一作者',
    }),
  });
  assert.equal(cfg.siteName, '统一站');
  assert.equal(cfg.siteUrl, 'https://one.example.com');
  assert.equal(cfg.faviconUrl, '/logo.ico');
  assert.equal(cfg.appleTouchIcon, '/touch.png');
  assert.equal(cfg.shortName, '统');
  assert.equal(cfg.brandEn, 'Uni Tools');
  assert.equal(cfg.author, '统一作者');
  // Derived icon fields (ogImage included) follow the JSON favicon value.
  assert.equal(cfg.ogImage, 'https://one.example.com/logo.ico');
  assert.equal(cfg.logoUrl, 'https://one.example.com/logo.ico');
  assert.equal(cfg.brandName, '统一站');
});

test('loadSiteConfig accepts an object SITE_CONFIG and ignores unusable JSON', () => {
  const obj = loadSiteConfig({ [SITE_CONFIG_JSON_ENV]: { siteName: '对象站', siteUrl: 'https://obj.example.com' } });
  assert.equal(obj.siteName, '对象站');

  for (const bad of ['not json{', '[]', '"str"', 'null', '']) {
    const cfg = loadSiteConfig({ [SITE_CONFIG_JSON_ENV]: bad });
    assert.equal(cfg.siteName, DEFAULT_SITE_CONFIG.siteName, String(bad));
  }
});

test('individual variables win over the SITE_CONFIG JSON', () => {
  const cfg = loadSiteConfig({
    SITE_NAME: '单变量站',
    SITE_URL: 'https://var.example.com',
    [SITE_CONFIG_JSON_ENV]: JSON.stringify({ siteName: 'JSON站', siteUrl: 'https://json.example.com', brandEn: 'Json Tools' }),
  });
  assert.equal(cfg.siteName, '单变量站');
  assert.equal(cfg.siteUrl, 'https://var.example.com');
  // Untouched by a single variable, the JSON value still applies.
  assert.equal(cfg.brandEn, 'Json Tools');
});

test('derived icon fields follow favicon and site name unless explicit', () => {
  const derived = loadSiteConfig({ FAVICON_URL: '/a/b.png', SITE_URL: 'https://x.example.com', SITE_NAME: '新站名' });
  assert.equal(derived.appleTouchIcon, '/a/b.png');
  assert.equal(derived.logoUrl, 'https://x.example.com/a/b.png');
  assert.equal(derived.ogImage, 'https://x.example.com/a/b.png');
  assert.equal(derived.shortName, '新站名');

  const explicit = loadSiteConfig({
    FAVICON_URL: '/a/b.png', SITE_URL: 'https://x.example.com', SITE_NAME: '新站名',
    APPLE_TOUCH_ICON: '/touch.ico', LOGO_URL: 'https://cdn.example.com/logo.svg', SHORT_NAME: '短',
  });
  assert.equal(explicit.appleTouchIcon, '/touch.ico');
  assert.equal(explicit.logoUrl, 'https://cdn.example.com/logo.svg');
  assert.equal(explicit.shortName, '短');

  // Default favicon keeps the dedicated share image and original short name.
  const defaults = loadSiteConfig();
  assert.equal(defaults.appleTouchIcon, DEFAULT_SITE_CONFIG.faviconUrl);
  assert.equal(defaults.logoUrl, DEFAULT_SITE_CONFIG.logoUrl);
  assert.equal(defaults.ogImage, DEFAULT_SITE_CONFIG.ogImage);
  assert.equal(defaults.shortName, DEFAULT_SITE_CONFIG.shortName);
});

test('SITE_CONFIG_ENV_KEYS covers every config key', () => {
  assert.deepEqual(Object.keys(SITE_CONFIG_ENV_KEYS).sort(), Object.keys(DEFAULT_SITE_CONFIG).sort());
});

test('applySiteConfigToText rewrites icon links, manifest and short_name', () => {
  const html = '<link rel="icon" href="/favicon.svg" type="image/svg+xml">'
    + '<link rel="apple-touch-icon" href="/favicon.svg">'
    + '<link rel="manifest" href="/site.webmanifest">'
    + `<img class="brand-logo" src="${DEFAULT_SITE_CONFIG.logoUrl}" alt="">`
    + `<script type="application/ld+json">{"@type":"Organization","logo":"${DEFAULT_SITE_CONFIG.logoUrl}"}</script>`;
  const out = applySiteConfigToText(html, loadSiteConfig({
    SITE_NAME: '新站', SITE_URL: 'https://new.example.com',
    FAVICON_URL: '/logo.ico', APPLE_TOUCH_ICON: '/touch.png', MANIFEST_URL: '/manifest.json',
    LOGO_URL: 'https://new.example.com/logo.ico',
  }));
  assert.ok(out.includes('<link rel="icon" href="/logo.ico" type="image/x-icon">'));
  assert.ok(out.includes('<link rel="apple-touch-icon" href="/touch.png">'));
  assert.ok(out.includes('<link rel="manifest" href="/manifest.json">'));
  assert.ok(out.includes('"logo":"https://new.example.com/logo.ico"'));
  assert.ok(out.includes('class="brand-logo" src="https://new.example.com/logo.ico"'));
  assert.ok(!out.includes(siteHost(DEFAULT_SITE_CONFIG.siteUrl)));

  const manifest = '{\n  "name": "' + DEFAULT_SITE_CONFIG.siteName + '",\n  "short_name": "' + DEFAULT_SITE_CONFIG.shortName + '",\n  "icons": [\n    { "src": "/favicon.svg", "sizes": "any" }\n  ]\n}';
  const manifestOut = applySiteConfigToText(manifest, loadSiteConfig({ SITE_NAME: '新站', FAVICON_URL: '/x.ico', SHORT_NAME: '新短名' }));
  assert.ok(manifestOut.includes('"name": "新站"'));
  assert.ok(manifestOut.includes('"short_name": "新短名"'));
  assert.ok(manifestOut.includes('"src": "/x.ico"'));
});

test('client normalizeSiteConfig derives the new icon fields', () => {
  const cfg = normalizeSiteConfig({ siteName: '客户端站', siteUrl: 'https://c.example.com', faviconUrl: '/fav.ico' });
  assert.equal(cfg.appleTouchIcon, '/fav.ico');
  assert.equal(cfg.logoUrl, 'https://c.example.com/fav.ico');
  assert.equal(cfg.ogImage, 'https://c.example.com/fav.ico');
  assert.equal(cfg.shortName, '客户端站');
  const explicit = normalizeSiteConfig({ faviconUrl: '/f.png', appleTouchIcon: '/t.png', logoUrl: 'https://l.example.com/l.png', shortName: '短' });
  assert.equal(explicit.appleTouchIcon, '/t.png');
  assert.equal(explicit.logoUrl, 'https://l.example.com/l.png');
  assert.equal(explicit.shortName, '短');
});

test('applySiteConfigToDocument updates icon links and JSON-LD logo', () => {
  const attrs = () => {
    const map = {};
    const el = { textContent: '', setAttribute: (k, v) => { map[k] = v; }, removeAttribute: (k) => { delete map[k]; }, appendChild: () => {}, get attributes() { return map; } };
    return el;
  };
  const elements = {};
  const doc = {
    querySelector: (sel) => {
      if (!elements[sel]) elements[sel] = attrs();
      return elements[sel];
    },
    createElement: () => ({ textContent: '' }),
  };
  const ld = { textContent: JSON.stringify({ '@graph': [{ '@type': 'Organization', logo: DEFAULT_CLIENT_SITE_CONFIG.logoUrl, name: DEFAULT_CLIENT_SITE_CONFIG.siteName }] }) };
  const fakeDoc = {
    querySelector: (sel) => (sel === '#ld-json' ? ld : doc.querySelector(sel)),
    createElement: doc.createElement,
  };
  applySiteConfigToDocument(fakeDoc, {
    siteName: '文档站', siteUrl: 'https://d.example.com', faviconUrl: '/logo.png',
    appleTouchIcon: '/touch.png', manifestUrl: '/manifest.json', logoUrl: 'https://d.example.com/logo.png',
  });
  assert.equal(elements['link[rel="icon"]'].attributes.href, '/logo.png');
  assert.equal(elements['link[rel="icon"]'].attributes.type, 'image/png');
  assert.equal(elements['link[rel="apple-touch-icon"]'].attributes.href, '/touch.png');
  assert.equal(elements['link[rel="manifest"]'].attributes.href, '/manifest.json');
  assert.equal(elements['.brand-logo'].attributes.src, 'https://d.example.com/logo.png');
  const parsed = JSON.parse(ld.textContent);
  assert.equal(parsed['@graph'][0].logo, 'https://d.example.com/logo.png');
  assert.equal(parsed['@graph'][0].name, '文档站');
});

test('kuaishouAtlasImages rebuilds every image of an atlas post', () => {
  // 形状取自快手 photo 节点（catbus / Kuaishou-Spider 对齐）：{cdn, list:[path]}
  const direct = kuaishouAtlasImages({
    atlas: { cdn: 'p2.a.yximgs.com', list: ['/ufile/atlas/a.jpg', 'ufile/atlas/b.jpg'] },
  });
  assert.deepEqual(direct, ['https://p2.a.yximgs.com/ufile/atlas/a.jpg', 'https://p2.a.yximgs.com/ufile/atlas/b.jpg']);

  // ext_params.atlas + cdn 为数组 + list 里混入绝对地址和 {url}
  const nested = kuaishouAtlasImages({
    ext_params: {
      atlas: {
        cdn: [{ cdn: 'p23.a.yximgs.com' }],
        list: ['https://p5.a.yximgs.com/c.jpg', { url: '/ufile/atlas/d.jpg' }],
      },
    },
  });
  assert.deepEqual(nested, ['https://p5.a.yximgs.com/c.jpg', 'https://p23.a.yximgs.com/ufile/atlas/d.jpg']);

  // 单图 / 视频没有 atlas，返回空数组交给 coverUrls 兜底
  assert.deepEqual(kuaishouAtlasImages({ coverUrls: [{ url: 'https://p2.a.yximgs.com/x.jpg' }] }), []);
  assert.deepEqual(kuaishouAtlasImages({ atlas: { list: [] } }), []);
  assert.deepEqual(kuaishouAtlasImages({}), []);
});

test('normalizeHotList ranks 1..N and maps Douyin fields', () => {
  const raw = [
    { position: 0, word: '置顶要闻', hot_value: 0, sentence_id: '1', label: 3 },
    { position: 1, word: '第一条', hot_value: 12049916, sentence_id: '2', word_cover: { url_list: ['https://p3.example/a.jpg'] }, video_count: 11 },
    { position: 1, word: '并列的重复名次', hot_value: 9000000, sentence_id: '3' },
    { position: 2, word: '', hot_value: 1 },
  ];
  const out = normalizeHotList('douyin', raw, { activeTime: 1797256658 });
  assert.equal(out.platform, 'douyin');
  assert.equal(out.board, 'hot_search');
  assert.equal(out.updated_at, 1797256658);
  // 空标题丢弃，名次按下标重排，不再出现重复的 1
  assert.deepEqual(out.items.map((i) => i.rank), [1, 2, 3]);
  assert.deepEqual(out.items.map((i) => i.title), ['置顶要闻', '第一条', '并列的重复名次']);
  assert.equal(out.items[1].hot_value, 12049916);
  assert.equal(out.items[1].cover, 'https://p3.example/a.jpg');
  assert.equal(out.items[1].url, 'https://www.douyin.com/hot/2');
  assert.equal(out.items[1].stats.videos, 11);
  assert.equal(out.items[0].hot_label, '爆');
  assert.equal(out.items[1].hot_label, '');
  assert.equal(out.items[0].meta.position, 0);
});

test('normalizeHotList tolerates junk and honours limit', () => {
  assert.deepEqual(normalizeHotList('douyin', null).items, []);
  assert.deepEqual(normalizeHotList('douyin', [{}, { word: '   ' }]).items, []);
  const many = Array.from({ length: 60 }, (_, i) => ({ word: `话题${i}`, position: i + 1 }));
  assert.equal(normalizeHotList('douyin', many, { limit: 50 }).items.length, 50);
});

test('pickTopicVideoId reads the first work out of a hot page', () => {
  const html = '<html><a href="/video/7719154575692795145?foo=1">x</a><a href="/video/7715699625374921339">y</a>'
    + '<script>{"shareUrl":"https://www.iesdouyin.com/share/video/7719154575692795145/"}</script></html>';
  assert.equal(pickTopicVideoId(html), '7719154575692795145');
  // 短 id、非数字、空壳都不该误判。
  assert.equal(pickTopicVideoId('<a href="/video/123">'), '');
  assert.equal(pickTopicVideoId('<a href="/video/abc123456789012345">'), '');
  assert.equal(pickTopicVideoId(''), '');
  assert.equal(pickTopicVideoId(null), '');
});

test('normalizeAweme keeps Live Photo video_url alongside static cover', () => {
  const a = normalizeAweme({
    aweme_id: '7722333823702804598',
    aweme_type: 68,
    images: [
      { url_list: ['https://cdn.example.com/cover0.jpg'], download_url_list: ['https://cdn.example.com/dl0.jpg'], width: 1080, height: 1920 },
      {
        url_list: ['https://cdn.example.com/cover1.jpg'],
        video: {
          clip_type: 4,
          play_addr_h264: { uri: 'v2700fgi0000clip1h264', url_list: ['https://cdn.example.com/clip1-h264.mp4'] },
          play_addr: { uri: 'v2700fgi0000clip1', url_list: ['https://cdn.example.com/clip1.mp4'] },
          bit_rate: [
            { is_h265: 1, play_addr: { url_list: ['https://cdn.example.com/clip1-hevc.mp4'] } },
            { is_h265: 0, is_bytevc1: 0, play_addr: { url_list: ['https://cdn.example.com/clip1-540p-h264.mp4'] } },
          ],
        },
      },
      { url_list: ['https://cdn.example.com/cover2.jpg'], video: { download_addr: { uri: 'v2700fgi0000clip2', url_list: ['https://cdn.example.com/clip2.mp4'] } } },
      // 边界：video 对象存在但既无 url_list 也无 uri 时不应被误判为实况。
      { url_list: ['https://cdn.example.com/cover3.jpg'], video: {} },
    ],
  });
  assert.equal(a.type, 'images');
  assert.equal(a.images[0].url, 'https://cdn.example.com/cover0.jpg');
  assert.equal(a.images[0].video_url, '');
  assert.equal(a.images[0].video_id, '');
  assert.equal(a.images[1].video_url, 'https://cdn.example.com/clip1-h264.mp4');
  assert.equal(a.images[1].video_id, 'v2700fgi0000clip1h264');
  assert.equal(a.images[2].video_url, 'https://cdn.example.com/clip2.mp4');
  assert.equal(a.images[2].video_id, 'v2700fgi0000clip2');
  assert.equal(a.images[3].video_url, '');
  assert.equal(a.images[3].video_id, '');
});

test('normalizeAweme and parseDouyinUrl tag platform douyin and music ext', () => {
  const a = normalizeAweme({
    aweme_id: '7707966273220995301',
    desc: 'demo',
    music: { title: '原声', author: '作者', play_url: { url_list: ['https://sf11-cdn-tos.douyinstatic.com/obj/ies-music/7704161781544995594.mp3'] } },
  });
  assert.equal(a.platform, 'douyin');
  assert.equal(a.music.ext, 'mp3');
  assert.equal(normalizeAweme({ aweme_id: '1', music: { play_url: { url_list: ['https://cdn.example.com/a.m4a?x=1'] } } }).music.ext, 'm4a');
  assert.equal(normalizeAweme({ aweme_id: '1', music: {} }).music.ext, 'mp3');

  assert.equal(parseDouyinUrl('https://www.douyin.com/video/7707966273220995301')?.platform, 'douyin');
  assert.equal(parseDouyinUrl('https://www.douyin.com/user/MS4wLjABAAAAabcdefghijklmnopqrstuvwxyz')?.platform, 'douyin');
  assert.equal(parseDouyinUrl('https://live.douyin.com/646041702694')?.platform, 'douyin');
});

test('hot page shell threshold stays well under a real SSR page', () => {
  // 空壳实测 72 914 字节，带凭证的完整页约 900 KB；阈值取中间偏下。
  assert.ok(HOT_PAGE_SHELL_BYTES > 72_914 && HOT_PAGE_SHELL_BYTES < 900_000);
});

test('zip.js builds a store-only archive with valid headers and CRC', async () => {
  const { buildZipBlob, crc32 } = await import('../public/zip.js');
  const enc = new TextEncoder();
  const a = enc.encode('hello zip');
  const b = enc.encode('第二张图片');
  assert.equal(crc32(a), 0xac95738b);
  const blob = buildZipBlob([
    { name: '标题-1.jpg', chunks: [a], size: a.length, crc: crc32(a) },
    { name: '标题-2.png', chunks: [b], size: b.length, crc: crc32(b) },
  ]);
  const buf = Buffer.from(await blob.arrayBuffer());
  // local file header magic at 0, EOCD magic at the tail, 2 entries recorded.
  assert.equal(buf.readUInt32LE(0), 0x04034b50);
  const eocd = buf.length - 22;
  assert.equal(buf.readUInt32LE(eocd), 0x06054b50);
  assert.equal(buf.readUInt16LE(eocd + 10), 2);
  // UTF-8 flag is set on the first local header.
  assert.equal(buf.readUInt16LE(6) & 0x0800, 0x0800);
  assert.ok(buf.includes(Buffer.from('标题-1.jpg')));
  assert.ok(buf.includes(Buffer.from('第二张图片')));
  assert.throws(() => buildZipBlob([]), /没有内容/);
});


test('1.16 platforms host whitelists and URL parsers', async () => {
  for (const host of ['jimeng.jianying.com', 'www.jimeng.jianying.com', 'v.jimeng.aiseet.atry.com']) assert.equal(isJimengHost(host), true, host);
  for (const host of ['evil-jimeng.jianying.com', 'jianying.com', 'jimeng.jianying.com.evil.com', '']) assert.equal(isJimengHost(host), false, host);

  assert.equal(extractJimengUrl('快来看看 https://jimeng.jianying.com/ai-tool/detail/7718786282658221336?from=share。'), 'https://jimeng.jianying.com/ai-tool/detail/7718786282658221336?from=share');
  assert.deepEqual(parseJimengUrl('https://jimeng.jianying.com/ai-tool/detail/7718786282658221336').id, '7718786282658221336');
  assert.equal(parseJimengUrl('https://jimeng.jianying.com/ai-tool/detail/123'), null);
  assert.equal(parseJimengUrl('https://evil.jimeng.jianying.com.evil.dev/detail/7718786282658221336'), null);

  for (const host of ['www.doubao.com', 'doubao.com', 'api.doubao.com']) assert.equal(isDoubaoHost(host), true, host);
  for (const host of ['doubao.com.evil.dev', 'evil-doubao.com', 'doubaocdn.com', '']) assert.equal(isDoubaoHost(host), false, host);
  assert.equal(extractDoubaoUrl('豆包分享 https://www.doubao.com/thread/w123456789abc 复制打开'), 'https://www.doubao.com/thread/w123456789abc');
  assert.equal(parseDoubaoUrl('https://www.doubao.com/thread/abcdef123456').id, 'abcdef123456');
  assert.equal(parseDoubaoUrl('https://www.doubao.com/thread/share?share_id=xyz987654321').id, 'xyz987654321');
  assert.equal(parseDoubaoUrl('https://www.doubao.com/chat/'), null);

  for (const host of ['music.163.com', '163cn.tv', 'www.163cn.tv']) assert.equal(isNeteaseHost(host), true, host);
  for (const host of ['163.com', 'music.163.com.evil.com', 'evil-163cn.tv', '']) assert.equal(isNeteaseHost(host), false, host);
  assert.equal(extractNeteaseUrl('分享单曲 https://music.163.com/song?id=3472139655&userid=1 来听'), 'https://music.163.com/song?id=3472139655&userid=1');
  assert.equal(parseNeteaseUrl('https://music.163.com/song?id=3472139655')?.type, 'music');
  assert.equal(parseNeteaseUrl('https://music.163.com/#/song?id=3472139655')?.id, '3472139655');
  assert.equal(parseNeteaseUrl('https://music.163.com/playlist?id=3778678'), null);
  assert.equal(parseNeteaseUrl('https://music.163.com/mv?id=10942123'), null);
});

test('doubao main_url decoding and watermark filtering', async () => {
  const { createHash, createCipheriv } = await import('node:crypto');
  const target = 'https://doubaocdn.com/video/origin.mp4?logo_type=unwatermarked';

  assert.equal(await decodeDoubaoMainUrl(target), target);
  assert.equal(await decodeDoubaoMainUrl(Buffer.from(target).toString('base64')), target);
  assert.equal(await decodeDoubaoMainUrl(Buffer.from(target).toString('base64url')), target);

  const keySeed = Buffer.from('0123456789abcdef0123456789abcdef').toString('base64');
  const salt = Buffer.from('4dd4c2e6b83162090e52b3c7a6733ba41cb2462b829ab58a196b39db57177524f49baf7f08e8d68d26a72e37c1a95a2f1f05a51892aef2949732b62a38aadd58', 'hex');
  const d1 = createHash('sha512').update(Buffer.from('0123456789abcdef0123456789abcdef')).digest();
  const d2 = createHash('sha512').update(Buffer.concat([d1, salt])).digest();
  const key = d2.subarray(0, 16);
  const iv = d2.subarray(16, 32);

  // 1) plain ciphertext without qAAB 4-byte header -> base64 of ciphertext
  const c1 = createCipheriv('aes-128-cbc', key, iv);
  const enc1 = Buffer.concat([c1.update(Buffer.from(target)), c1.final()]);
  assert.equal(await decodeDoubaoMainUrl(enc1.toString('base64'), keySeed), target);

  // 2) qAAB + header variant (payload starts with a8 00 01 00)
  const c2 = createCipheriv('aes-128-cbc', key, iv);
  const enc2 = Buffer.concat([c2.update(Buffer.from(target)), c2.final()]);
  const wrapped = Buffer.concat([Buffer.from('qAAB'), Buffer.from([0xa8, 0x00, 0x01, 0x00]), enc2]);
  assert.equal(await decodeDoubaoMainUrl(wrapped.toString('base64'), keySeed), target);

  // 3) missing keySeed or wrong keySeed returns '' instead of throwing
  assert.equal(await decodeDoubaoMainUrl(wrapped.toString('base64')), '');
  assert.equal(await decodeDoubaoMainUrl(wrapped.toString('base64'), Buffer.from('short').toString('base64')), '');
  assert.equal(await decodeDoubaoMainUrl('not-base64-!!!', keySeed), '');

  assert.equal(isDoubaoWatermarkUrl('https://x.com/a.mp4?logo_type=watermark'), true);
  assert.equal(isDoubaoWatermarkUrl('https://x.com/lr/video_gen_watermark_1.mp4'), true);
  assert.equal(isDoubaoWatermarkUrl('https://x.com/a.mp4?lr=video_gen_watermark'), true);
  assert.equal(isDoubaoWatermarkUrl('https://x.com/a.mp4?logo_type=unwatermarked'), false);
  assert.equal(isDoubaoWatermarkUrl(target), false);
  assert.equal(isDoubaoWatermarkUrl(''), true);
});

test('package-release extracts the matching CHANGELOG section and filters local artifacts', async () => {
  const { extractChangelogSection, shouldInclude } = await import('./package-release.mjs');
  const md = [
    '# 更新日志', '',
    '## 1.12.0 — 2026-12-27', '', '- 新功能 A', '- 新功能 B', '',
    '## 1.11.0 — 2026-12-26', '', '- 旧功能', '',
  ].join('\n');
  const sec = extractChangelogSection(md, '1.12.0');
  assert.ok(sec.includes('新功能 A') && sec.includes('新功能 B'));
  assert.ok(!sec.includes('旧功能'));
  assert.equal(extractChangelogSection(md, '9.9.9'), '');

  assert.equal(shouldInclude('src/index.js'), true);
  assert.equal(shouldInclude('public/app.js'), true);
  assert.equal(shouldInclude('node_modules/wrangler/wrangler-dist/cli.js'), false);
  assert.equal(shouldInclude('.wrangler/state/v3/do/x.sqlite'), false);
  assert.equal(shouldInclude('.edgeone/config.json'), false);
  assert.equal(shouldInclude('dist/douyin-tool-1.12.0.zip'), false);
  assert.equal(shouldInclude('.dev.vars'), false);
});
