// Offline unit tests for the pure helpers (no network, no Worker needed).
// node --test scripts/test-unit.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  isKuaishouHost, extractKuaishouUrl, parseKuaishouUrl, toKuaishouPage,
} from '../src/lib/kuaishou.js';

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