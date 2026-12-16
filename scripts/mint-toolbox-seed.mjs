// 独立任务：只铸新 ck 推送到外部工具站插件，不碰原版 seeds.js / wrangler deploy。
// 与原版 Refresh guest seeds & deploy 完全解耦，可单独启停、单独触发。
// 只在 GitHub Actions 跑（需要 chromium）；配 TOOLBOX_SEED_URL + TOOLBOX_SEED_TOKEN 才推送。
// Usage: PLAYWRIGHT_CHROMIUM_PATH=/usr/local/bin/chromium node scripts/mint-toolbox-seed.mjs
import { chromium } from 'playwright';
import { DEVICE } from '../src/seeds.js';

const COUNT = Number(process.env.TOOLBOX_SEED_COUNT || 3);
const UA = DEVICE.ua;
const POST_URL = (process.env.TOOLBOX_SEED_URL || '').trim();
const TOKEN = process.env.TOOLBOX_SEED_TOKEN || '';

function jwtWebId(token) {
  try {
    const part = String(token || '').split('.')[1];
    if (!part) return '';
    const b64 = part.replace(/-/g, '+').replace(/_/g, '/');
    const raw = Buffer.from(b64 + '='.repeat((4 - b64.length % 4) % 4), 'base64').toString('utf8');
    return raw.match(/"id"\s*:\s*"?([0-9]{8,})"?/)?.[1] || '';
  } catch { return ''; }
}

async function mintOne(browser, index) {
  const context = await browser.newContext({
    userAgent: UA,
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
  });
  const page = await context.newPage();
  const notes = [];
  try {
    await page.goto('https://www.douyin.com/discover', { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.waitForTimeout(3500);
    let cookies = await context.cookies('https://www.douyin.com');
    let map = Object.fromEntries(cookies.map((c) => [c.name, c.value]));
    if (!map.UIFID_TEMP) {
      await page.goto('https://www.douyin.com/', { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
      await page.waitForTimeout(3000);
      cookies = await context.cookies('https://www.douyin.com');
      map = Object.fromEntries(cookies.map((c) => [c.name, c.value]));
    }
    const webid = jwtWebId(map.web_sign_token) || map.webid || '';
    const seed = {
      id: `seed${index}`,
      ttwid: map.ttwid || '',
      uifid: map.UIFID_TEMP || '',
      svwebid: map.s_v_web_id || 'verify_',
      webid: String(webid || ''),
      created: Math.floor(Date.now() / 1000),
    };
    if (!/^1%7C/.test(seed.ttwid) || seed.ttwid.length < 80) notes.push('ttwid missing');
    if (!/^[0-9a-f]{120,}$/i.test(seed.uifid)) notes.push('UIFID_TEMP missing');
    if (!/^\d{8,}$/.test(seed.webid)) notes.push('webid missing');
    if (notes.length) {
      console.warn(`seed${index}: ${notes.join(', ')}; cookies=${Object.keys(map).join(',')}`);
      return null;
    }
    return seed;
  } finally {
    await context.close();
  }
}

if (!POST_URL) {
  console.error('TOOLBOX_SEED_URL 未配置，外部推送任务没有目标，退出。');
  process.exit(1);
}

const launchOptions = { headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] };
if (process.env.PLAYWRIGHT_CHROMIUM_PATH) launchOptions.executablePath = process.env.PLAYWRIGHT_CHROMIUM_PATH;
const browser = await chromium.launch(launchOptions);
const seeds = [];
try {
  for (let i = 0; i < COUNT; i++) {
    const seed = await mintOne(browser, seeds.length);
    if (!seed) continue;
    seeds.push(seed);
    if (seeds.length >= COUNT) break;
  }
} finally {
  await browser.close();
}

if (!seeds.length) {
  console.error('No seeds minted. Douyin may be showing a challenge; try again later.');
  process.exit(1);
}

const payload = { token: TOKEN, seeds };
const baseUrl = POST_URL.replace(/\/+$/, '');
const url = `${baseUrl}/api/douyintool/seedRefresh`;
// 工具站插件路由挂了 RefererCheck 中间件，要求 Referer 的 host 与请求 host 同源。
// Node fetch 默认不带 Referer，会被判 403 Access Denied，这里用目标 origin 动态补上。
const res = await fetch(url, {
  method: 'POST',
  headers: {
    'content-type': 'application/json',
    'user-agent': UA,
    'origin': new URL(baseUrl).origin,
    'referer': `${new URL(baseUrl).origin}/`,
  },
  body: JSON.stringify(payload),
  signal: AbortSignal.timeout(20000),
});
const text = await res.text();
console.log(`POST ${url} -> ${res.status}: ${text.slice(0, 400)}`);
if (!res.ok) process.exit(1);
try {
  const json = JSON.parse(text);
  if (json.status !== 'ok') {
    console.error(`外部站点拒绝推送：${json.message || text}`);
    process.exit(1);
  }
} catch {
  console.error('外部站点返回的不是 JSON，按失败处理。');
  process.exit(1);
}
console.log(`已向外部站点推送 ${seeds.length} 组新 ck。`);
