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

// Four new platforms (Bilibili, Xiaohongshu, Weibo, Xigua/Toutiao).
let biliBvid = '';
let biliPic = '';
try {
  const rank = await fetch('https://api.bilibili.com/x/web-interface/ranking/v2?rid=0&type=all', {
    headers: { 'user-agent': 'Mozilla/5.0', Referer: 'https://www.bilibili.com/' },
    signal: AbortSignal.timeout(15000),
  }).then((r) => r.json());
  biliBvid = rank?.data?.list?.[0]?.bvid || '';
  biliPic = rank?.data?.list?.[0]?.pic || '';
} catch { /* fallback to parse failure check */ }
if (biliBvid) {
  const bili = await post('/api/parse?full=1', { text: `https://www.bilibili.com/video/${biliBvid}` });
  const item = bili.data?.data;
  ok('bilibili parse full=1', bili.res.ok && bili.data?.platform === 'bilibili' && item?.platform === 'bilibili' && item?.video?.qualities?.[0]?.url, `${biliBvid}, HTTP ${bili.res.status}`);
  const biliDetail = await get(`/api/bili/video?id=${biliBvid}`);
  ok('bilibili detail endpoint', biliDetail.res.ok && biliDetail.data?.platform === 'bilibili' && biliDetail.data?.video?.qualities?.length > 0, `HTTP ${biliDetail.res.status}`);
} else ok('bilibili parse full=1', false, 'could not fetch bilibili ranking bvid');

const upstreamExpectOrGuard = async (label, route, expectedPlatform) => {
  const r = await get(route);
  if (r.res.ok) {
    const d = r.data;
    ok(label, d?.platform === expectedPlatform && (d?.type === 'video' ? Boolean(d.video?.qualities?.length) : Boolean(d.images?.length)), `200 ${d?.type}`);
  } else {
    ok(label, r.res.status >= 400 && r.res.status < 600 && Boolean(r.data?.error) && r.data?.code !== 'INTERNAL', `HTTP ${r.res.status} code=${r.data?.code}`);
  }
};
await upstreamExpectOrGuard('xiaohongshu guard / parse', '/api/xhs/note?q=65a1b2c3d4e5f60718293a4b', 'xiaohongshu');
await upstreamExpectOrGuard('weibo guard / parse', '/api/weibo/status?q=RxoGZ2yy6', 'weibo');
// Xigua guest path: m.toutiao.com/i{id}/info/ + pre-signed VOD GetPlayInfo, no login.
const XG_VIDEO = '6996881461559165471';
const xg = await get(`/api/xigua/video?q=${XG_VIDEO}`);
ok('xigua guest video parse', xg.res.ok && xg.data?.platform === 'xigua' && xg.data?.type === 'video' && xg.data?.video?.qualities?.length > 0, `${xg.data?.desc?.slice(0, 18)} · ${xg.data?.video?.qualities?.length || 0} qualities · ${xg.ms}ms`);
ok('xigua qualities have playable mp4 urls', (xg.data?.video?.qualities || []).every((q) => q.url.startsWith('https://') && q.watermark === false));
if (xg.data?.video?.qualities?.[0]?.url) {
  const p = await fetch(`${BASE}/api/media/proxy?url=${encodeURIComponent(xg.data.video.qualities[0].url)}`, { headers: { range: 'bytes=0-1023' }, signal: AbortSignal.timeout(20000) });
  await p.body?.cancel();
  ok('xigua vod stream via media proxy', [200, 206].includes(p.status), `HTTP ${p.status}, acao=${p.headers.get('access-control-allow-origin')}`);
} else ok('xigua vod stream via media proxy', false, 'no quality url');

const proxyBadHost = await get(`/api/media/proxy?url=${encodeURIComponent('https://evil-example.com/a.jpg')}`);
ok('media proxy rejects non-allowlisted host', proxyBadHost.res.status === 400, `HTTP ${proxyBadHost.res.status}`);
const proxySpoofHost = await get(`/api/media/proxy?url=${encodeURIComponent('https://hdslb.com.evil.dev/a.jpg')}`);
ok('media proxy rejects suffix spoof', proxySpoofHost.res.status === 400, `HTTP ${proxySpoofHost.res.status}`);
if (biliPic) {
  const proxyImg = await fetch(`${BASE}/api/media/proxy?url=${encodeURIComponent(biliPic)}`, { headers: { range: 'bytes=0-1023' }, signal: AbortSignal.timeout(20000) });
  await proxyImg.body?.cancel();
  ok('media proxy streams allowlisted hdslb image', [200, 206].includes(proxyImg.status) && proxyImg.headers.get('access-control-allow-origin') === '*', `HTTP ${proxyImg.status}, acao=${proxyImg.headers.get('access-control-allow-origin')}`);
}

// Three guest-friendly platforms added in 1.15.0: Pipigx, Pipixia, Zuiyou.
const ppgx = await post('/api/parse?full=1', { text: 'https://h5.pipigx.com/pp/post/905853439414' });
ok('pipigx parse full=1', ppgx.res.ok && ppgx.data?.platform === 'pipigx' && ppgx.data?.data?.type === 'video' && ppgx.data.data.video.qualities.length > 0, `${ppgx.data?.data?.id} · HTTP ${ppgx.res.status}`);
const ppgxDetail = await get('/api/pipigx/post?q=905853439414');
ok('pipigx detail endpoint', ppgxDetail.res.ok && ppgxDetail.data?.platform === 'pipigx' && (ppgxDetail.data?.video?.qualities?.length || 0) > 0, `${ppgxDetail.data?.video?.qualities?.length || 0} qualities`);
const ppgxGuard = await get('/api/pipigx/post?q=%20');
ok('pipigx param guard', ppgxGuard.res.status === 400, `HTTP ${ppgxGuard.res.status}`);
const ppgxStreamUrl = ppgx.data?.data?.video?.qualities?.[0]?.url || ppgxDetail.data?.video?.qualities?.[0]?.url || '';
if (ppgxStreamUrl) {
  const p = await fetch(`${BASE}/api/media/proxy?url=${encodeURIComponent(ppgxStreamUrl)}`, { headers: { range: 'bytes=0-1023' }, signal: AbortSignal.timeout(20000) });
  await p.body?.cancel();
  ok('pipigx video stream via media proxy', [200, 206].includes(p.status) && p.headers.get('access-control-allow-origin') === '*', `HTTP ${p.status}`);
} else ok('pipigx video stream via media proxy', false, 'no quality url');

const ppxia = await post('/api/parse?full=1', { text: 'https://h5.pipix.com/ppx/item/6863294377570081027' });
ok('pipixia parse full=1 keeps precise id', ppxia.res.ok && ppxia.data?.platform === 'pipixia' && ppxia.data?.data?.id === '6863294377570081027' && ppxia.data?.data?.video?.qualities?.length > 0, `${ppxia.data?.data?.id} · HTTP ${ppxia.res.status}`);
const ppxiaDetail = await get('/api/pipixia/item?q=7135817857069226240');
ok('pipixia detail endpoint', ppxiaDetail.res.ok && ppxiaDetail.data?.platform === 'pipixia' && (ppxiaDetail.data?.video?.qualities?.length || 0) > 0, `${ppxiaDetail.data?.type} · ${ppxiaDetail.data?.video?.qualities?.length || 0} qualities`);
const ppxiaGuard = await get('/api/pipixia/item?q=');
ok('pipixia param guard', ppxiaGuard.res.status === 400, `HTTP ${ppxiaGuard.res.status}`);
const ppxStreamUrl = ppxia.data?.data?.video?.qualities?.[0]?.url || ppxiaDetail.data?.video?.qualities?.[0]?.url || '';
if (ppxStreamUrl) {
  const p = await fetch(`${BASE}/api/media/proxy?url=${encodeURIComponent(ppxStreamUrl)}`, { headers: { range: 'bytes=0-1023' }, signal: AbortSignal.timeout(20000) });
  await p.body?.cancel();
  ok('pipixia video stream via media proxy', [200, 206].includes(p.status) && p.headers.get('access-control-allow-origin') === '*', `HTTP ${p.status}`);
} else ok('pipixia video stream via media proxy', false, 'no quality url');

const zy = await get('/api/zuiyou/post?q=429416804');
ok('zuiyou video detail', zy.res.ok && zy.data?.platform === 'zuiyou' && zy.data?.type === 'video' && zy.data?.video?.qualities?.length > 0, `${zy.data?.desc?.slice(0, 16)} · HTTP ${zy.res.status}`);
const zyImg = await get('/api/zuiyou/post?q=429361045');
ok('zuiyou image album detail', zyImg.res.ok && zyImg.data?.type === 'images' && (zyImg.data?.images?.length || 0) >= 5, `${zyImg.data?.images?.length || 0} images`);
if (zyImg.data?.images?.[0]?.url) {
  const p = await fetch(`${BASE}/api/media/proxy?url=${encodeURIComponent(zyImg.data.images[0].url)}`, { headers: { range: 'bytes=0-1023' }, signal: AbortSignal.timeout(30000) });
  await p.body?.cancel();
  ok('zuiyou image via media proxy', [200, 206].includes(p.status) && (p.headers.get('content-type') || '').startsWith('image/'), `HTTP ${p.status} ${p.headers.get('content-type')}`);
} else ok('zuiyou image via media proxy', false, 'no image url');
const zyParse = await post('/api/parse?full=1', { text: '【最右】https://izuiyou.com/?pid=429416804 复制打开' });
ok('zuiyou parse full=1 from share text', zyParse.res.ok && zyParse.data?.platform === 'zuiyou' && zyParse.data?.data?.type === 'video', `HTTP ${zyParse.res.status}`);
const zyGuard = await get('/api/zuiyou/post?q=%20');
ok('zuiyou param guard', zyGuard.res.status === 400, `HTTP ${zyGuard.res.status}`);
if (zy.data?.video?.qualities?.[0]?.url) {
  const p = await fetch(`${BASE}/api/media/proxy?url=${encodeURIComponent(zy.data.video.qualities[0].url)}`, { headers: { range: 'bytes=0-1023' }, signal: AbortSignal.timeout(20000) });
  await p.body?.cancel();
  ok('zuiyou video stream via media proxy', [200, 206].includes(p.status) && p.headers.get('access-control-allow-origin') === '*', `HTTP ${p.status}`);
} else ok('zuiyou video stream via media proxy', false, 'no quality url');

// 1.16.0: Jimeng, Doubao, NetEase Cloud Music.
const jmVideo = await get('/api/jimeng/item?q=7718786282658221336');
ok('jimeng video parse', jmVideo.res.ok && jmVideo.data?.platform === 'jimeng' && jmVideo.data?.type === 'video' && (jmVideo.data?.video?.qualities?.length || 0) > 0, `${jmVideo.data?.desc?.slice(0, 16)} · HTTP ${jmVideo.res.status} · ${jmVideo.data?.video?.qualities?.length || 0} q`);
const jmImg = await get('/api/jimeng/item?q=7679494784482053401');
ok('jimeng image album parse', jmImg.res.ok && jmImg.data?.type === 'images' && (jmImg.data?.images?.length || 0) >= 1, `${jmImg.data?.images?.length || 0} images · HTTP ${jmImg.res.status}`);
const jmParse = await post('/api/parse?full=1', { text: '【即梦】https://jimeng.jianying.com/ai-tool/detail/7718786282658221336 复制打开' });
ok('jimeng parse full=1 from share text', jmParse.res.ok && jmParse.data?.platform === 'jimeng' && jmParse.data?.data?.type === 'video', `HTTP ${jmParse.res.status}`);
const jmGuard = await get('/api/jimeng/item?q=');
ok('jimeng param guard', jmGuard.res.status === 400, `HTTP ${jmGuard.res.status}`);
if (jmVideo.data?.video?.qualities?.[0]?.url) {
  const p = await fetch(`${BASE}/api/media/proxy?url=${encodeURIComponent(jmVideo.data.video.qualities[0].url)}`, { headers: { range: 'bytes=0-1023' }, signal: AbortSignal.timeout(30000) });
  await p.body?.cancel();
  ok('jimeng video stream via media proxy', [200, 206].includes(p.status) && p.headers.get('access-control-allow-origin') === '*', `HTTP ${p.status}`);
} else ok('jimeng video stream via media proxy', false, 'no quality url');

const wy = await get('/api/netease/song?q=2163210456');
ok('netease song detail (with lyrics)', wy.res.ok && wy.data?.platform === 'netease' && wy.data?.type === 'music' && /^https:\/\//.test(wy.data?.music?.url || '') && Boolean(wy.data?.music?.lyric), `${wy.data?.music?.title} · ${wy.data?.music?.bitrate || 0}bps · lyric ${(wy.data?.music?.lyric || '').length} chars · HTTP ${wy.res.status}`);
const wyPure = await get('/api/netease/song?q=3472139655');
ok('netease pure-music detail (lyric optional)', wyPure.res.ok && wyPure.data?.type === 'music' && /^https:\/\//.test(wyPure.data?.music?.url || ''), `${wyPure.data?.music?.title} · HTTP ${wyPure.res.status}`);
const wyParse = await post('/api/parse?full=1', { text: '分享单曲 https://music.163.com/song?id=3472139655 快来听' });
ok('netease parse full=1 music type', wyParse.res.ok && wyParse.data?.platform === 'netease' && wyParse.data?.type === 'music' && wyParse.data?.data?.type === 'music', `HTTP ${wyParse.res.status} type=${wyParse.data?.type}`);
const wyPlaylist = await get(`/api/netease/song?q=${encodeURIComponent('https://music.163.com/playlist?id=3778678')}`);
ok('netease rejects playlist url', [400, 404, 502].includes(wyPlaylist.res.status) && wyPlaylist.data?.code !== 'INTERNAL', `HTTP ${wyPlaylist.res.status} code=${wyPlaylist.data?.code}`);
const wyGuard = await get('/api/netease/song?q=%20');
ok('netease param guard', wyGuard.res.status === 400, `HTTP ${wyGuard.res.status}`);
if (wy.data?.music?.url) {
  const p = await fetch(`${BASE}/api/media/proxy?url=${encodeURIComponent(wy.data.music.url)}`, { headers: { range: 'bytes=0-1023' }, signal: AbortSignal.timeout(20000) });
  await p.body?.cancel();
  ok('netease audio stream via media proxy', [200, 206].includes(p.status) && (p.headers.get('content-type') || '').includes('audio'), `HTTP ${p.status} ${p.headers.get('content-type')}`);
} else ok('netease audio stream via media proxy', false, 'no audio url');

const dbGuard = await get('/api/doubao/post?q=');
ok('doubao param guard', dbGuard.res.status === 400, `HTTP ${dbGuard.res.status}`);
const dbInvalid = await get(`/api/doubao/post?q=${encodeURIComponent('invalid_share_id_000000')}`);
ok('doubao invalid share returns structured error (not 500 INTERNAL)', !dbInvalid.res.ok && dbInvalid.res.status < 600 && Boolean(dbInvalid.data?.error) && dbInvalid.data?.code !== 'INTERNAL', `HTTP ${dbInvalid.res.status} code=${dbInvalid.data?.code}`);
const dbShareUrl = 'https://www.doubao.com/thread/xKF1PktymeXXDbWpX';
const dbImg = await get(`/api/doubao/post?q=${encodeURIComponent(dbShareUrl)}`);
ok('doubao real thread image album parse (cookieless)', dbImg.res.ok && dbImg.data?.platform === 'doubao' && dbImg.data?.type === 'images' && (dbImg.data?.images?.length || 0) >= 2, `${dbImg.data?.images?.length || 0} images · HTTP ${dbImg.res.status}`);
if (dbImg.data?.images?.[0]?.url) {
  const p = await fetch(`${BASE}/api/media/proxy?url=${encodeURIComponent(dbImg.data.images[0].url)}`, { headers: { range: 'bytes=0-1023' }, signal: AbortSignal.timeout(30000) });
  await p.body?.cancel();
  ok('doubao image via media proxy', [200, 206].includes(p.status) && (p.headers.get('content-type') || '').startsWith('image/'), `HTTP ${p.status} ${p.headers.get('content-type')}`);
} else ok('doubao image via media proxy', false, 'no image url');
const dbParse = await post('/api/parse?full=1', { text: `${dbShareUrl} 豆包的分享地址` });
ok('doubao parse full=1 outer/inner type aligned', dbParse.res.ok && dbParse.data?.platform === 'doubao' && dbParse.data?.type === 'images' && dbParse.data?.data?.type === 'images', `HTTP ${dbParse.res.status} type=${dbParse.data?.type} inner=${dbParse.data?.data?.type}`);
const dbVideoUrl = 'https://www.doubao.com/thread/xjmmyauVi5evxrhju';
const dbVideo = await get(`/api/doubao/post?q=${encodeURIComponent(dbVideoUrl)}`);
ok('doubao real thread video parse (cookieless, not cover image)', dbVideo.res.ok && dbVideo.data?.platform === 'doubao' && dbVideo.data?.type === 'video' && (dbVideo.data?.video?.qualities?.length || 0) >= 1 && (dbVideo.data?.images?.length || 0) === 0, `${dbVideo.data?.video?.qualities?.[0]?.label || ''} ${dbVideo.data?.video?.qualities?.[0]?.codec || ''} watermark=${dbVideo.data?.video?.qualities?.[0]?.watermark} · HTTP ${dbVideo.res.status}`);
const dbVideoStreamUrl = dbVideo.data?.video?.default_url || dbVideo.data?.video?.qualities?.[0]?.url;
if (dbVideoStreamUrl) {
  const p = await fetch(`${BASE}/api/media/proxy?url=${encodeURIComponent(dbVideoStreamUrl)}`, { headers: { range: 'bytes=0-1023' }, signal: AbortSignal.timeout(30000) });
  await p.body?.cancel();
  ok('doubao video stream via media proxy', [200, 206].includes(p.status) && (p.headers.get('content-type') || '').startsWith('video/'), `HTTP ${p.status} ${p.headers.get('content-type')}`);
} else ok('doubao video stream via media proxy', false, 'no video url');
const dbVideoParse = await post('/api/parse?full=1', { text: `${dbVideoUrl} 视频的分享` });
ok('doubao video parse full=1 outer/inner type aligned', dbVideoParse.res.ok && dbVideoParse.data?.type === 'video' && dbVideoParse.data?.data?.type === 'video', `HTTP ${dbVideoParse.res.status} type=${dbVideoParse.data?.type} inner=${dbVideoParse.data?.data?.type}`);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
