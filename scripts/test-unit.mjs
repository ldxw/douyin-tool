// Offline unit tests for the pure helpers (no network, no Worker needed).
// node --test scripts/test-unit.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  isKuaishouHost, extractKuaishouUrl, parseKuaishouUrl, toKuaishouPage, kuaishouAtlasImages,
} from '../src/lib/kuaishou.js';
import { normalizeHotList } from '../src/lib/hot.js';
import { pickTopicVideoId, HOT_PAGE_SHELL_BYTES } from '../src/lib/douyin.js';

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

test('hot page shell threshold stays well under a real SSR page', () => {
  // 空壳实测 72 914 字节，带凭证的完整页约 900 KB；阈值取中间偏下。
  assert.ok(HOT_PAGE_SHELL_BYTES > 72_914 && HOT_PAGE_SHELL_BYTES < 900_000);
});
