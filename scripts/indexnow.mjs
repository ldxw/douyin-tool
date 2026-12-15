// Submit the site URL to IndexNow (Bing/Yandex/Seznam/Naver et al.).
// The key file must already be deployed at /<key>.txt.
const SITE = (process.env.SITE_URL || 'https://tool.example.com').replace(/\/+$/, '');
const KEY = process.env.INDEXNOW_KEY || 'indexnowkey0001';
const KEY_LOCATION = process.env.INDEXNOW_KEY_LOCATION || `${SITE}/${KEY}.txt`;

const payload = {
  host: new URL(SITE).host,
  key: KEY,
  keyLocation: KEY_LOCATION,
  urlList: [`${SITE}/`],
};

const res = await fetch('https://api.indexnow.org/indexnow', {
  method: 'POST',
  headers: { 'content-type': 'application/json; charset=utf-8' },
  body: JSON.stringify(payload),
  signal: AbortSignal.timeout(20000),
});
const text = await res.text();
console.log(`IndexNow HTTP ${res.status}${text ? `: ${text.slice(0, 300)}` : ''}`);
if (![200, 202, 204].includes(res.status)) process.exit(1);
