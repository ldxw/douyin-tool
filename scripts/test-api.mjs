// End-to-end checks against a running Worker (wrangler dev).
// BASE=http://127.0.0.1:8787 node scripts/test-api.mjs
const BASE = (process.env.BASE || 'http://127.0.0.1:8787').replace(/\/$/, '');
const VIDEO = '7707966273220995301';
const IMAGE = '7711186441636112847';
const USER = 'chenhuina888666';
const RID = '646041702694';
let pass = 0, fail = 0;

const ok = (name, cond, extra = '') => {
  if (cond) { pass++; console.log(`✓ ${name}${extra ? ` — ${extra}` : ''}`); }
  else { fail++; console.error(`✗ ${name}${extra ? ` — ${extra}` : ''}`); }
};
async function get(path) {
  const t0 = performance.now();
  const res = await fetch(`${BASE}${path}`, { signal: AbortSignal.timeout(45000) });
  const data = await res.json().catch(() => null);
  return { res, data, ms: Math.round(performance.now() - t0) };
}
async function post(path, body) {
  const res = await fetch(`${BASE}${path}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    signal: AbortSignal.timeout(45000),
  });
  return { res, data: await res.json().catch(() => null) };
}

console.log(`Testing ${BASE}\n`);
const health = await get('/api/health');
ok('health', health.res.ok && health.data?.ok === true, `${health.ms}ms`);

// Use a stable live URL here; short links expire and would make CI flaky.
const share = await post('/api/parse', { text: 'https://live.douyin.com/646041702694' });
ok('parse live link', share.data?.type === 'live' && /^\d{5,}$/.test(share.data?.web_rid || ''), `${share.data?.web_rid} / room ${share.data?.room_id}`);

const aweme = await get(`/api/aweme?id=${VIDEO}`);
ok('aweme video', aweme.res.ok && aweme.data?.type === 'video' && aweme.data?.video?.qualities?.length > 0, `${aweme.data?.video?.qualities?.length || 0} qualities, ${aweme.ms}ms`);
ok('aweme default CDN', /^https:\/\//.test(aweme.data?.video?.default_url || ''));
ok('aweme video id', /^[A-Za-z0-9_-]{8,}$/.test(aweme.data?.video?.video_id || ''), aweme.data?.video?.video_id);
const cdn = await get(`/api/video-url?vid=${encodeURIComponent(aweme.data?.video?.video_id || '')}&ratio=1080p`);
ok('video cdn url', cdn.res.ok && /(douyinvod|zjcdn|douyincdn)\.com/.test(cdn.data?.url || ''), (cdn.data?.url || '').slice(0, 42));
const badRatio = await get(`/api/video-url?vid=${encodeURIComponent(aweme.data?.video?.video_id || '')}&ratio=4k`);
ok('video ratio guard', badRatio.res.status === 400, `HTTP ${badRatio.res.status}`);

const image = await get(`/api/aweme?id=${IMAGE}`);
ok('aweme images', image.res.ok && image.data?.type === 'images' && image.data?.images?.length >= 2, `${image.data?.images?.length || 0} images`);
ok('plain images have no live fields', (image.data?.images || []).every((x) => !x.video_url && !x.video_id));

// Live Photo: video_id lets the client re-sign a fresh CDN URL so 1h-expired clip links never 403.
const LIVE = '7717608292617259707';
const livePhoto = await get(`/api/aweme?id=${LIVE}`);
const liveClips = (livePhoto.data?.images || []).filter((x) => x.video_id);
ok('live photo clips carry video_id', livePhoto.res.ok && livePhoto.data?.type === 'images' && liveClips.length > 0, `${liveClips.length} live clips, ${livePhoto.ms}ms`);
const liveCdn = liveClips.length
  ? await get(`/api/video-url?vid=${encodeURIComponent(liveClips[0].video_id)}&ratio=1080p`)
  : { res: { ok: false }, data: null };
ok('live clip fresh url resolves', liveCdn.res.ok && /^https:\/\//.test(liveCdn.data?.url || ''), (liveCdn.data?.url || '').slice(0, 48));
if (liveCdn.data?.url) {
  const head = await fetch(liveCdn.data.url, { method: 'GET', headers: { range: 'bytes=0-1023' }, signal: AbortSignal.timeout(15000) });
  await head.body?.cancel();
  ok('live clip fresh url is playable', head.status === 200 || head.status === 206, `HTTP ${head.status}, acao=${head.headers.get('access-control-allow-origin')}`);
} else ok('live clip fresh url is playable', false, 'no resolved url');

const comments = await get(`/api/comments?id=${VIDEO}&cursor=0&count=20`);
ok('comments page 1', comments.res.ok && comments.data?.comments?.length > 0 && comments.data?.total > 0, `${comments.data?.comments?.length} / total ${comments.data?.total}`);
const rich = await get('/api/comments?id=7709821996414509305&cursor=0&count=20');
const richPage2 = rich.res.ok && rich.data?.has_more
  ? await get(`/api/comments?id=7709821996414509305&cursor=${encodeURIComponent(rich.data.cursor || 20)}&count=20`)
  : { res: rich.res, data: { comments: [] } };
const richItems = [...(rich.data?.comments || []), ...(richPage2.data?.comments || [])];
const stickerCount = richItems.filter((c) => c.sticker?.url).length;
const imageCount = richItems.reduce((n, c) => n + (c.images?.length || 0), 0);
ok('comment rich media', rich.res.ok && stickerCount + imageCount >= 2, `${stickerCount} stickers, ${imageCount} images`);
const first = comments.data?.comments?.find((c) => c.reply_total > 0);
if (first) {
  const replies = await get(`/api/replies?id=${VIDEO}&comment_id=${first.id}&cursor=0&count=10`);
  ok('level-2 replies', replies.res.ok && replies.data?.comments?.length > 0, `${replies.data?.comments?.length} replies, total ${replies.data?.total}`);
} else ok('level-2 replies', false, 'no comment with replies');

const user = await get(`/api/user?q=${USER}`);
ok('user lookup', user.res.ok && /^MS4wLjABAAAA/.test(user.data?.user?.sec_uid || ''), `${user.data?.user?.nickname} · ${user.data?.user?.aweme_count} works`);
const posts = await get(`/api/user/posts?sec_uid=${encodeURIComponent(user.data?.user?.sec_uid || '')}&cursor=0&count=18`);
ok('user posts', posts.res.ok && posts.data?.posts?.length > 0, `${posts.data?.posts?.length} posts, has_more=${posts.data?.has_more}`);

if (!process.env.SKIP_LIVE) {
  const live = await get(`/api/live?rid=${RID}`);
  if (live.res.ok) {
    ok('live room', live.data?.room_id && Array.isArray(live.data?.streams), `${live.data?.title} · live=${live.data?.is_live} · ${live.data?.streams?.length} streams`);
    if (live.data?.is_live && live.data?.streams?.length) {
      const msgs = await get(`/api/live/messages?rid=${RID}&room_id=${encodeURIComponent(live.data.room_id)}`);
      ok('live messages', msgs.res.ok && Array.isArray(msgs.data?.messages), `${msgs.data?.messages?.length} events, cursor=${String(msgs.data?.cursor).slice(0, 24)}`);
    } else console.log('• live room is offline; message check skipped');
  } else {
    console.log(`• live room unavailable (${live.res.status}); skipped`);
  }
}

// ---- Kuaishou (guest SSR + H5 REST, no signature) ----
// Ids are canonical, not short links: short links expire and would make CI flaky.
const KS_PHOTO = '5259923052565676944';
const ksShare = await post('/api/parse', { text: 'https://www.kuaishou.com/short-video/3xmy6jghjywn8dq 复制此消息，打开【快手】直接观看！' });
ok('ks parse share text', ksShare.data?.platform === 'kuaishou' && ksShare.data?.type === 'video' && ksShare.data?.id === '3xmy6jghjywn8dq', `${ksShare.data?.id}`);

const ksPhoto = await get(`/api/ks/photo?id=${KS_PHOTO}`);
ok('ks photo', ksPhoto.res.ok && ksPhoto.data?.stats?.digg > 0 && ksPhoto.data?.video?.default_url?.startsWith('https://'), `${ksPhoto.data?.stats?.digg} likes, ${ksPhoto.ms}ms`);

// 图集：HORIZONTAL_ATLAS，ext_params.atlas.list 里是全部图片，不能只出第一张。
const KS_ATLAS = '5255982458694010725';
const ksAtlas = await get(`/api/ks/photo?id=${KS_ATLAS}`);
ok('ks atlas images', ksAtlas.res.ok && ksAtlas.data?.type === 'images' && (ksAtlas.data?.images?.length || 0) > 1, `${ksAtlas.data?.images?.length || 0} images, ${ksAtlas.ms}ms`);
ok('ks atlas per-image size', (ksAtlas.data?.images || []).every((img) => /^https:\/\//.test(img.url) && img.width > 0 && img.height > 0));

const ksFull = await post('/api/parse?full=1', { text: `https://c.kuaishou.com/fw/photo/3xmy6jghjywn8dq` });
ok('ks full=1 single round trip', ksFull.data?.data?.id === KS_PHOTO && ksFull.data?.data?.stats?.comment > 0, `${ksFull.data?.data?.stats?.comment} comments`);

const hot = await get('/api/hot?platform=douyin');
const hotItems = hot.data?.items || [];
ok('hot list', hot.res.ok && hotItems.length >= 20 && hotItems[0].rank === 1 && hotItems.every((it, i) => it.rank === i + 1), `${hotItems.length} items, ${hot.ms}ms`);
ok('hot item shape', hotItems.every((it) => it.title && /^https:\/\/www\.douyin\.com\/hot/.test(it.url)));

const hotTopicSid = String(hotItems[0]?.url || '').split('/').pop();
const hotTopic = await get(`/api/hot/topic?sentence_id=${hotTopicSid}`);
ok('hot topic video', hotTopic.res.ok && /^\d{15,20}$/.test(hotTopic.data?.aweme_id || '') && hotTopic.data?.url?.endsWith(`/video/${hotTopic.data.aweme_id}`), `${hotTopic.data?.aweme_id} ${hotTopic.ms}ms`);
const hotTopicCached = await get(`/api/hot/topic?sentence_id=${hotTopicSid}`);
// 第二次必须是同一份映射，并且带边缘缓存头——这里比时间不稳（cron 可能已经预热过）。
ok('hot topic cached',
  hotTopicCached.data?.aweme_id === hotTopic.data?.aweme_id
  && /s-maxage=1800/.test(hotTopicCached.res.headers.get('cache-control') || ''),
  `${hotTopicCached.ms}ms, cc=${hotTopicCached.res.headers.get('cache-control')}`);
const hotTopicBad = await get('/api/hot/topic?sentence_id=abc');
ok('hot topic param guard', hotTopicBad.res.status === 400, `HTTP ${hotTopicBad.res.status}`);

const cmtFresh = await get(`/api/comments?id=${VIDEO}&cursor=0&count=20&fresh=1`);
ok('comments fresh bypass', cmtFresh.res.ok && Array.isArray(cmtFresh.data?.comments), `${cmtFresh.ms}ms`);

const hotBadPlatform = await get('/api/hot?platform=kuaishou');
ok('hot platform guard', hotBadPlatform.res.status === 400, `HTTP ${hotBadPlatform.res.status}`);

await get('/api/hot?platform=douyin&fresh=1');
const hotFresh = await get('/api/hot?platform=douyin&fresh=1');
ok('hot refresh throttle', hotFresh.res.status === 429, `HTTP ${hotFresh.res.status}`);

const ksComments = await get(`/api/ks/comments?id=${KS_PHOTO}`);
const ksItems = ksComments.data?.comments || [];
ok('ks comments', ksComments.res.ok && ksItems.length > 0 && ksComments.data?.total > 0, `${ksItems.length} / total ${ksComments.data?.total}, ${ksComments.ms}ms`);
ok('ks comment shape', ksItems.every((c) => typeof c.text === 'string' && c.user?.nickname && !('reply_to' in c && c.reply_to === undefined)));

const ksRoot = ksItems.find((c) => c.reply_total > 0 && (c.sub_comments?.length || 0) < c.reply_total);
if (ksRoot) {
  const ksReplies = await get(`/api/ks/replies?id=${KS_PHOTO}&comment_id=${ksRoot.id}`);
  ok('ks level-2 replies', ksReplies.res.ok && ksReplies.data?.comments?.length > 0, `${ksReplies.data?.comments?.length} replies, total ${ksReplies.data?.total}`);
} else console.log('• no ks comment needed a reply fetch; skipped');

// Bare KwaiId cannot open a profile page — the route must explain that, not 500.
const ksBareUser = await get('/api/ks/user?q=iiiuu34666999');
ok('ks bare id explains share-link need', ksBareUser.res.status === 400 && ksBareUser.data?.code === 'NEED_SHARE_LINK', `HTTP ${ksBareUser.res.status}`);
const ksBadPhoto = await get('/api/ks/photo?id=%20');
ok('ks photo param guard', ksBadPhoto.res.status === 400, `HTTP ${ksBadPhoto.res.status}`);

// Security / input guards
const foreign = await post('/api/parse', { text: 'https://example.com/video/1234567890' });
ok('reject non-douyin url', foreign.res.status === 400 && foreign.data?.code === 'BAD_INPUT', `HTTP ${foreign.res.status}`);
const fakeWork = await post('/api/parse', { text: 'https://evil.example/video/1234567890' });
ok('reject foreign video path', fakeWork.res.status === 400, `HTTP ${fakeWork.res.status}`);
const longText = await post('/api/parse', { text: 'x'.repeat(3000) });
ok('reject over-long text', longText.res.status === 400, `HTTP ${longText.res.status}`);
const chunked = await fetch(`${BASE}/api/parse`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: new ReadableStream({
    start(c) { c.enqueue(new TextEncoder().encode(`{"text":"${'a'.repeat(60000)}"}`)); c.close(); },
  }),
  duplex: 'half',
  signal: AbortSignal.timeout(20000),
});
ok('reject chunked oversize body', chunked.status === 413, `HTTP ${chunked.status}`);
const badMethod = await post('/api/aweme', {});
ok('read endpoint method guard', badMethod.res.status === 405, `HTTP ${badMethod.res.status}`);
const badLive = await get('/api/live/messages?rid=123456789&room_id=not-a-room');
ok('live message param guard', badLive.res.status === 400, `HTTP ${badLive.res.status}`);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
