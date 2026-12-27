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
import { pickTopicVideoId, HOT_PAGE_SHELL_BYTES, normalizeAweme, pickLiveH264Urls } from '../src/lib/douyin.js';
import { parseStsdCodecs, inspectMp4Codecs } from '../public/mp4-codec.js';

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
  assert.deepEqual(a.images[0].video_h264_urls, []);
  assert.equal(a.images[1].video_url, 'https://cdn.example.com/clip1-h264.mp4');
  assert.equal(a.images[1].video_id, 'v2700fgi0000clip1h264');
  assert.deepEqual(a.images[1].video_h264_urls, [
    'https://cdn.example.com/clip1-h264.mp4',
    'https://cdn.example.com/clip1-540p-h264.mp4',
    'https://cdn.example.com/clip1.mp4',
  ]);
  assert.equal(a.images[2].video_url, 'https://cdn.example.com/clip2.mp4');
  assert.equal(a.images[2].video_id, 'v2700fgi0000clip2');
  assert.deepEqual(a.images[2].video_h264_urls, ['https://cdn.example.com/clip2.mp4']);
  assert.equal(a.images[3].video_url, '');
  assert.equal(a.images[3].video_id, '');
  assert.deepEqual(a.images[3].video_h264_urls, []);
});

test('pickLiveH264Urls skips HEVC/ByteVC1 gears, dedupes and caps at 6 URLs', () => {
  assert.deepEqual(pickLiveH264Urls(null), []);
  assert.deepEqual(pickLiveH264Urls({ is_h265: 1, play_addr: { url_list: ['https://cdn.example.com/hevc.mp4'] }, download_addr: { is_h265: 1, url_list: ['https://cdn.example.com/dl-hevc.mp4'] } }), []);
  const out = pickLiveH264Urls({
    play_addr_h264: { is_h265: 0, url_list: ['https://cdn.example.com/a.mp4', 'notaurl', 'https://cdn.example.com/b.mp4'] },
    bit_rate: [
      { is_h265: 1, play_addr: { url_list: ['https://cdn.example.com/hevc1.mp4'] } },
      { is_h265: 0, is_bytevc1: 1, play_addr: { url_list: ['https://cdn.example.com/bytevc1.mp4'] } },
      { is_h265: 0, is_bytevc1: 0, play_addr: { url_list: ['https://cdn.example.com/b.mp4', 'https://cdn.example.com/c.mp4'] } },
      { is_h265: 0, is_bytevc1: 0, play_addr: { url_list: ['https://cdn.example.com/d.mp4', 'https://cdn.example.com/e.mp4', 'https://cdn.example.com/f.mp4', 'https://cdn.example.com/g.mp4'] } },
    ],
    play_addr: { url_list: ['https://cdn.example.com/fallback.mp4'] },
  });
  assert.deepEqual(out, [
    'https://cdn.example.com/a.mp4',
    'https://cdn.example.com/b.mp4',
    'https://cdn.example.com/c.mp4',
    'https://cdn.example.com/d.mp4',
    'https://cdn.example.com/e.mp4',
    'https://cdn.example.com/f.mp4',
  ]);
});

const mp4Box = (type, ...payload) => {
  const body = Buffer.concat(payload);
  const hdr = Buffer.alloc(8);
  hdr.writeUInt32BE(body.length + 8, 0);
  hdr.write(type, 4, 'ascii');
  return Buffer.concat([hdr, body]);
};
const sampleEntry = (fmt) => {
  const hdr = Buffer.alloc(16); // 8 bytes reserved/size-prefix zeros + format
  hdr.write(fmt, 4, 'ascii');
  return mp4Box(fmt, hdr);
};
const stsdBox = (...entries) => mp4Box('stsd', Buffer.alloc(8), ...entries); // version/flags + entry_count

const stsdInMoov = (...entries) => {
  let node = stsdBox(...entries);
  for (const type of ['stbl', 'minf', 'mdia', 'trak', 'moov']) node = mp4Box(type, node);
  return node;
};

test('inspectMp4Codecs parses stsd box tree and distinguishes H.264 from HEVC', () => {
  const avcMp4 = Buffer.concat([mp4Box('ftyp', Buffer.from('isomavc1mp42', 'ascii')), stsdInMoov(sampleEntry('avc1'), sampleEntry('mp4a'))]);
  assert.deepEqual(parseStsdCodecs(avcMp4), ['avc1', 'mp4a']);
  const avcInfo = inspectMp4Codecs(avcMp4);
  assert.equal(avcInfo.hasAvc, true);
  assert.equal(avcInfo.conclusive, true);
  assert.equal(avcInfo.likelyUnsupported, false);

  for (const fmt of ['hvc1', 'hev1']) {
    const hevcMp4 = stsdInMoov(sampleEntry(fmt), sampleEntry('mp4a'));
    const info = inspectMp4Codecs(hevcMp4);
    assert.equal(info.hasAvc, false);
    assert.equal(info.hasHevc, true);
    assert.equal(info.likelyUnsupported, true, fmt);
  }

  // ftyp brand 里带 avc1 字样，但没有 stsd 视频轨：不能据此判定为 H.264 或 HEVC。
  const brandsOnly = mp4Box('ftyp', Buffer.from('isomavc1hvc1', 'ascii'));
  assert.equal(inspectMp4Codecs(brandsOnly).conclusive, false);
  assert.equal(inspectMp4Codecs(brandsOnly).likelyUnsupported, false);

  // 截断的 moov / 垃圾输入：不抛异常，conclusive=false。
  for (const bad of [avcMp4.subarray(0, 40), new Uint8Array([0, 0, 0, 1, 109, 111, 111, 118]), null, new Uint8Array(0)]) {
    const info = inspectMp4Codecs(bad);
    assert.equal(info.likelyUnsupported, false);
  }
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

test('gif.js LZW round-trips across code-size boundaries and dictionary resets', async () => {
  const { lzwEncode, encodeGif } = await import('../public/gif.js');
  const decode = (framed) => {
    let pos = 1;
    const bytes = [];
    while (framed[pos] !== 0) {
      const len = framed[pos++];
      for (let i = 0; i < len; i++) bytes.push(framed[pos++]);
    }
    let p = 0, bitBuf = 0, bitCnt = 0, codeSize = 9;
    const readCode = () => {
      while (bitCnt < codeSize) { bitBuf |= bytes[p++] << bitCnt; bitCnt += 8; }
      const c = bitBuf & ((1 << codeSize) - 1);
      bitBuf >>>= codeSize; bitCnt -= codeSize;
      return c;
    };
    let dict = [];
    const reset = () => {
      dict = Array.from({ length: 258 }, (_, i) => (i < 256 ? [i] : null));
      codeSize = 9;
    };
    reset();
    const out = [];
    let prev = null;
    for (let step = 0; step < 1000000; step++) {
      const c = readCode();
      if (c === 256) { reset(); prev = null; continue; }
      if (c === 257) return Uint8Array.from(out);
      const entry = dict[c] || [...prev, prev[0]];
      for (const b of entry) out.push(b);
      if (prev && dict.length < 4096) {
        dict.push([...prev, entry[0]]);
        if (dict.length === (1 << codeSize) && codeSize < 12) codeSize++;
      }
      prev = entry;
    }
    throw new Error('missing EOI');
  };
  for (const n of [0, 1, 10, 255, 4096, 60000]) {
    for (const mod of [256, 3]) {
      const src = new Uint8Array(n);
      let seed = n * 31 + mod;
      for (let i = 0; i < n; i++) {
        seed = (seed * 1103515245 + 12345) >>> 0;
        src[i] = (seed >>> 24) % mod;
      }
      const dec = decode(lzwEncode(src, 8));
      assert.equal(dec.length, src.length, `len mismatch n=${n}`);
      assert.ok(dec.every((v, i) => v === src[i]), `byte mismatch n=${n} mod=${mod}`);
    }
  }

  // Multi-frame GIF structure: header, logical screen, global palette, NETSCAPE loop, 2 GCE+image blocks, trailer.
  const w = 16, h = 16;
  const f1 = new Uint8Array(w * h * 4);
  const f2 = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    f1[i * 4] = 250; f1[i * 4 + 3] = 255;
    f2[i * 4 + 2] = 200; f2[i * 4 + 3] = 255;
  }
  const gif = encodeGif([f1, f2], w, h, [10, 12]);
  assert.equal(Buffer.from(gif.subarray(0, 6)).toString('ascii'), 'GIF89a');
  assert.equal(gif.readUInt16LE ? gif.readUInt16LE(6) : (gif[6] | (gif[7] << 8)), w);
  assert.equal(gif[gif.length - 1], 0x3b);
  assert.ok(Buffer.from(gif).includes(Buffer.from('NETSCAPE2.0')));
});

test('gif.js global palette keeps saturated colors and distinct frames stay distinct', async () => {
  const { encodeGif } = await import('../public/gif.js');
  const w = 48, h = 48;
  const makeFrame = (shift) => {
    const px = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const o = (y * w + x) * 4;
        const inBox = x >= shift && x < shift + 10 && y >= 10 && y < 20;
        px[o] = inBox ? 255 : 60;
        px[o + 1] = inBox ? 30 : 180;
        px[o + 2] = inBox ? 20 : 90;
        px[o + 3] = 255;
      }
    }
    return px;
  };
  const gif = encodeGif([makeFrame(2), makeFrame(26)], w, h, [8, 8]);
  // Logical screen descriptor starts at byte 6; packed field at byte 10 has GCT flag 0x80.
  const packed = gif[10];
  assert.ok(packed & 0x80, 'global color table flag set');
  const gctBytes = 3 * (2 ** ((packed & 7) + 1));
  const pal = gif.subarray(13, 13 + gctBytes);
  const colors = new Set();
  let saturated = 0;
  for (let i = 0; i < gctBytes; i += 3) {
    const r = pal[i], g = pal[i + 1], b = pal[i + 2];
    colors.add(`${r},${g},${b}`);
    if (Math.max(r, g, b) - Math.min(r, g, b) > 80) saturated += 1;
  }
  assert.ok(saturated >= 2, `expected saturated palette entries, got ${saturated}`);
  assert.ok(colors.size >= 2);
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
