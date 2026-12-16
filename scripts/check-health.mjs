// Production health check for a deployed tool-site Worker.
// BASE_URL=https://your-worker.workers.dev node scripts/check-health.mjs
// Writes health-report.md and exits non-zero when a critical check fails.
import { writeFileSync } from 'node:fs';

const BASE = (process.env.BASE_URL || process.env.DEPLOY_URL || '').replace(/\/+$/, '');
// Brand is runtime-configurable; refreshed from /api/site-config during the run.
let siteName = (process.env.SITE_NAME || '').trim() || '工具站';
const VIDEO = (process.env.HEALTH_VIDEO || '7707966273220995301').trim();
const IMAGE = (process.env.HEALTH_IMAGE || '7711186441636112847').trim();
const USER = (process.env.HEALTH_USER || 'chenhuina888666').trim();
const LIVE_RID = (process.env.HEALTH_LIVE_RID || '646041702694').trim();
const TIMEOUT = Number(process.env.HEALTH_TIMEOUT_MS || 45_000);
const startedAt = new Date();
const records = [];

if (!BASE) {
  writeReport();
  // Missing configuration is a setup state, not an outage. Exit 0 so the
  // scheduled workflow does not open/comment on an issue every 6 hours.
  console.log('::warning title=跳过健康检查::未配置 DEPLOY_URL，本次不检查线上接口。请在仓库 Variables 中添加 DEPLOY_URL。');
  process.exit(0);
}

function esc(value) {
  return String(value ?? '').replace(/[\r\n|]/g, ' ').slice(0, 180);
}
function markdownLink(value) {
  return `[${esc(value)}](${esc(value)})`;
}
function escRe(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
function writeReport() {
  const rows = records.map((r) => `| ${esc(r.name)} | ${r.ok ? '✅' : '❌'} | ${esc(r.detail)} | ${r.ms}ms |`).join('\n');
  const file = `# ${siteName} API 健康检查\n\n` +
    `- 目标：${BASE ? markdownLink(BASE) : '（未配置 DEPLOY_URL）'}\n` +
    `- 时间：${startedAt.toISOString()}\n` +
    `- 运行：${process.env.GITHUB_RUN_ID ? `[GitHub Actions #${process.env.GITHUB_RUN_ID}](https://github.com/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID})` : '本地'}\n\n` +
    `| 检查 | 结果 | 详情 | 耗时 |\n| --- | --- | --- | --- |\n${rows || '| 跳过 | ⚠️ | 未配置 DEPLOY_URL，无需检查 | 0ms |'}\n\n` +
    `> 本报告由 \`scripts/check-health.mjs\` 自动生成。接口和抖音远端都可能临时波动，失败会自动创建或更新 Issue。\n`;
  writeFileSync('health-report.md', file, 'utf8');
}
async function check(name, fn, { retries = 1 } = {}) {
  const t0 = performance.now();
  let lastError = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const detail = await fn();
      const ms = Math.round(performance.now() - t0);
      records.push({ name, ok: true, detail: String(detail || 'ok'), ms });
      console.log(`✓ ${name} — ${detail || 'ok'} (${ms}ms)`);
      return { ok: true, detail, ms };
    } catch (error) {
      lastError = error;
      if (attempt < retries) {
        console.warn(`… ${name} 第 ${attempt + 1} 次失败：${error.message}，1.5 秒后重试`);
        await new Promise((resolve) => setTimeout(resolve, 1500));
      }
    }
  }
  const ms = Math.round(performance.now() - t0);
  records.push({ name, ok: false, detail: lastError?.message || '未知错误', ms });
  console.error(`✗ ${name} — ${lastError?.message || '未知错误'} (${ms}ms)`);
  return { ok: false, error: lastError, detail: lastError?.message, ms };
}
async function request(path, options = {}) {
  const t0 = performance.now();
  const res = await fetch(`${BASE}${path}`, {
    ...options,
    signal: AbortSignal.timeout(TIMEOUT),
  });
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch { /* html or empty */ }
  if (!res.ok) {
    const err = new Error(`HTTP ${res.status}${data?.error ? ` · ${data.error}` : ''}`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return { data, text, res, ms: Math.round(performance.now() - t0) };
}
async function getJson(path) {
  const result = await request(path);
  if (!result.data) throw new Error('接口返回的不是 JSON');
  return result;
}

// Branding is runtime-configurable; read the active name before checking HTML.
try {
  const cfg = await getJson('/api/site-config');
  if (cfg.data?.siteName) siteName = cfg.data.siteName;
} catch { /* keep SITE_NAME / default fallback */ }

await check('首页静态资源', async () => {
  const result = await request('/');
  if (!new RegExp(`<title>[^<]*${escRe(siteName)}`).test(result.text)) {
    throw new Error(`首页标题未包含配置的站点名「${siteName}」`);
  }
  return `HTTP ${result.res.status} · ${Math.round(result.ms)}ms`;
});

await check('健康检查 /api/health', async () => {
  const result = await getJson('/api/health');
  if (result.data?.ok !== true) throw new Error('health.ok 不为 true');
  const seeds = result.data?.seeds ?? result.data?.seed_count ?? 0;
  return `HTTP ${result.res.status} · seeds=${seeds}`;
});

await check('作品链接解析 /api/parse', async () => {
  const result = await request('/api/parse', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ text: `https://www.douyin.com/video/${VIDEO}` }),
  });
  if (!result.data || result.data.type !== 'video' || !/^\d{8,}$/.test(result.data.id || '')) {
    throw new Error(`解析结果异常：${JSON.stringify(result.data).slice(0, 100)}`);
  }
  return `type=video · id=${result.data.id}`;
}, { retries: 2 });

await check('作品详情 /api/aweme', async () => {
  const result = await getJson(`/api/aweme?id=${encodeURIComponent(VIDEO)}`);
  if (!result.data?.id || result.data.type !== 'video') throw new Error('作品详情字段不完整');
  if (!Array.isArray(result.data.video?.qualities) || !result.data.video.qualities.length) throw new Error('没有解析到视频画质');
  if (!/^https:\/\//.test(result.data.video.default_url || '')) throw new Error('默认视频直链不是 HTTPS');
  if (!/^[A-Za-z0-9_-]{8,}$/.test(result.data.video.video_id || '')) throw new Error('缺少 video_id');
  return `${result.data.author?.nickname || '作品'} · ${result.data.video.qualities.length} 个画质 · ${result.ms}ms`;
});

await check('视频直链解析 /api/video-url', async () => {
  const aweme = await getJson(`/api/aweme?id=${encodeURIComponent(VIDEO)}`);
  const vid = aweme.data?.video?.video_id || '';
  const result = await getJson(`/api/video-url?vid=${encodeURIComponent(vid)}&ratio=1080p`);
  if (!/(douyinvod|zjcdn|douyincdn)\.com/.test(result.data?.url || '')) throw new Error('没有拿到 CDN 直链');
  return `${result.data.url.slice(0, 36)}… · ${result.ms}ms`;
});

await check('图文作品 /api/aweme', async () => {
  const result = await getJson(`/api/aweme?id=${encodeURIComponent(IMAGE)}`);
  if (result.data?.type !== 'images' || !Array.isArray(result.data.images) || result.data.images.length < 2) {
    throw new Error('图文作品解析失败');
  }
  return `${result.data.images.length} 张图片 · ${result.ms}ms`;
});

await check('评论列表 /api/comments', async () => {
  const result = await getJson(`/api/comments?id=${encodeURIComponent(VIDEO)}&cursor=0&count=20`);
  if (!Array.isArray(result.data?.comments)) throw new Error('comments 不是数组');
  if (!result.data.total) throw new Error('评论总数为 0');
  return `${result.data.comments.length} 条 / 共 ${result.data.total} 条`;
});

await check('账号资料 /api/user', async () => {
  const result = await getJson(`/api/user?q=${encodeURIComponent(USER)}`);
  if (!/^MS4wLjABAAAA/.test(result.data?.user?.sec_uid || '')) throw new Error('没有解析到 sec_uid');
  return `${result.data.user.nickname} · ${result.data.user.aweme_count} 个作品`;
});

await check('账号作品 /api/user/posts', async () => {
  const user = await getJson(`/api/user?q=${encodeURIComponent(USER)}`);
  if (!user.data?.user?.sec_uid) throw new Error('没有 sec_uid，无法继续检查作品列表');
  const result = await getJson(`/api/user/posts?sec_uid=${encodeURIComponent(user.data.user.sec_uid)}&cursor=0&count=18`);
  if (!Array.isArray(result.data?.posts) || !result.data.posts.length) throw new Error('作品列表为空');
  return `${result.data.posts.length} 个作品 · has_more=${result.data.has_more}`;
});

await check('直播间 /api/live', async () => {
  try {
    const result = await getJson(`/api/live?rid=${encodeURIComponent(LIVE_RID)}`);
    if (!result.data?.room_id) throw new Error('直播间字段不完整');
    if (result.data.is_live && (!Array.isArray(result.data.streams) || !result.data.streams.length)) {
      throw new Error('直播中但没有解析到流地址');
    }
    if (result.data.is_live) {
      const messages = await getJson(`/api/live/messages?rid=${encodeURIComponent(LIVE_RID)}&room_id=${encodeURIComponent(result.data.room_id)}`);
      if (!Array.isArray(messages.data?.messages)) throw new Error('弹幕接口没有返回 messages');
      return `${result.data.title || '直播间'} · 直播中 · ${result.data.streams.length} 个画质 · 弹幕 ${messages.data.messages.length} 条`;
    }
    return `${result.data.title || '直播间'} · 已结束（接口可访问，不判定为故障）`;
  } catch (error) {
    // A room that has ended or disappeared is normal. Only a transport/server
    // failure means the live endpoint is unhealthy.
    if (error.status === 404 && error.data?.code === 'LIVE_NOT_FOUND') {
      return `房间 ${LIVE_RID} 当前不可用（预期，直播会下播）`;
    }
    throw error;
  }
});

// 热榜 → 作品 依赖那对 __ac_* 凭证；过期后接口会 404，这条检查就是到期报警器。
await check('热榜 → 作品 /api/hot/topic', async () => {
  const hot = await getJson('/api/hot?platform=douyin');
  const first = (hot.data?.items || [])[0];
  const sid = String(first?.url || '').split('/').pop();
  if (!/^\d{6,20}$/.test(sid)) throw new Error('热榜里没有可用的热点 id');
  try {
    const topic = await getJson(`/api/hot/topic?sentence_id=${encodeURIComponent(sid)}`);
    const awemeId = String(topic.data?.aweme_id || '');
    if (!/^\d{15,20}$/.test(awemeId)) throw new Error('热点没有定位到作品');
    return `${first.title} → ${awemeId}`;
  } catch (error) {
    if (error.status === 404 && error.data?.code === 'HOT_AC_EXPIRED') {
      throw new Error('HOT_AC 凭证已过期，需要重铸（npm run seed 或手动派发 Refresh guest seeds）');
    }
    if (error.status === 404 && error.data?.code === 'HOT_TOPIC_EMPTY') {
      return `${first.title} · 该热点暂无代表作品（不判定为故障）`;
    }
    throw error;
  }
});

const failures = records.filter((r) => !r.ok);
writeReport();
console.log(`\n${records.length - failures.length} passed, ${failures.length} failed`);
if (failures.length) {
  console.error(`健康检查失败：${failures.map((r) => r.name).join('、')}`);
  process.exit(1);
}
