// Mint fresh anonymous Douyin cookies with a real browser.
// Usage: PLAYWRIGHT_CHROMIUM_PATH=/usr/local/bin/chromium node scripts/mint-seeds.mjs
// GitHub Actions: npx playwright install --with-deps chromium && npm run seed
import { chromium } from 'playwright';
import { DEVICE } from '../src/seeds.js';
import fs from 'node:fs/promises';

const COUNT = Number(process.env.SEED_COUNT || 3);
const OUT = new URL('../src/seeds.js', import.meta.url);
const UA = DEVICE.ua;

function jwtWebId(token) {
  try {
    const part = String(token || '').split('.')[1];
    if (!part) return '';
    const b64 = part.replace(/-/g, '+').replace(/_/g, '/');
    const raw = Buffer.from(b64 + '='.repeat((4 - b64.length % 4) % 4), 'base64').toString('utf8');
    // Keep it as text: JSON.parse would round a 19-digit id.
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
    // A clean landing page is enough for UIFID_TEMP + ttwid + web_sign_token.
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
    // 热榜详情页要用的反爬凭证，和访客种子一起铸、一起过期。
    const ac = {
      nonce: map.__ac_nonce || '',
      signature: map.__ac_signature || '',
      created: Math.floor(Date.now() / 1000),
    };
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
    return { seed, ac };
  } finally {
    await context.close();
  }
}

const launchOptions = { headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] };
if (process.env.PLAYWRIGHT_CHROMIUM_PATH) launchOptions.executablePath = process.env.PLAYWRIGHT_CHROMIUM_PATH;
const browser = await chromium.launch(launchOptions);
const seeds = [];
let hotAc = null;
try {
  for (let i = 0; i < COUNT; i++) {
    const minted = await mintOne(browser, seeds.length);
    if (!minted) continue;
    seeds.push(minted.seed);
    if (minted.ac?.signature) hotAc = minted.ac;
    if (seeds.length >= COUNT) break;
  }
} finally {
  await browser.close();
}

if (!seeds.length) {
  console.error('No seeds minted. Douyin may be showing a challenge; try again later or run with a headed browser.');
  process.exit(1);
}

const header = `// Guest cookie jars. Each was minted from a clean browser visit (no login).
// UIFID_TEMP/ttwid are valid for roughly a year; refresh with scripts/mint-seeds.mjs.
// Keep this file private: these are anonymous session credentials, not accounts.
`;
const hotHeader = `
// 热榜「话题 → 代表作品」要用的一对反爬凭证；只用来看公开热点页，不含账号。
// 过期后热点页会退回空壳，站点自动降级为跳原站；用 scripts/mint-seeds.mjs 重新铸。
`;
const hotBlock = hotAc ? `export const HOT_AC = ${JSON.stringify(hotAc, null, 2)};\n` : '';
const content = `${header}export const SEEDS = ${JSON.stringify(seeds, null, 2)};\n\nexport const DEVICE = ${JSON.stringify(DEVICE, null, 2)};\n${hotBlock ? `\n${hotHeader}${hotBlock}` : ''}`;
await fs.writeFile(OUT, content, 'utf8');
console.log(`Wrote ${seeds.length} seed(s) to src/seeds.js`);
for (const s of seeds) console.log(`${s.id}: webid=${s.webid} ttwid=${s.ttwid.length} uifid=${s.uifid.length}`);
