// x-secsdk-web-signature — MD5(uifid_ts_CONST_canonicalQuery).
import { md5Hex } from './md5.js';
import { encodeLoose } from './abogus.js';

export const WEBSIGN_CONST = 'A96D855A08C0A9707F8BEF0D9A527E4E';
const TS_KEY = 'timestamp';
const SIG_KEY = 'x-secsdk-web-signature';

const decode = (s) => {
  try { return decodeURIComponent(String(s).replace(/\+/g, ' ')); } catch { return String(s); }
};

export function canonicalQuery(raw) {
  const parts = [];
  for (const pair of String(raw).split('&')) {
    if (!pair) continue;
    const idx = pair.indexOf('=');
    const key = idx >= 0 ? pair.slice(0, idx) : pair;
    const value = idx >= 0 ? pair.slice(idx + 1) : '';
    parts.push(`${decode(key)}=${encodeLoose(decode(value))}`);
  }
  return parts.join('&');
}

export function signUrl(url, { ts = Math.floor(Date.now() / 1000), uifid = '' } = {}) {
  const [base, raw = ''] = String(url).split('?');
  const kept = raw.split('&').filter((pair) => {
    if (!pair) return false;
    const name = pair.split('=', 1)[0];
    return name !== TS_KEY && name !== SIG_KEY;
  }).join('&');

  let canon = canonicalQuery(kept);
  const names = canon.split('&').filter(Boolean).map((p) => p.split('=', 1)[0]);
  if (!names.includes('uifid') && uifid) {
    canon = canon ? `${canon}&uifid=${encodeLoose(uifid)}` : `uifid=${encodeLoose(uifid)}`;
  }
  const signedQuery = canon ? `${canon}&${TS_KEY}=${ts}` : `${TS_KEY}=${ts}`;

  let uifidValue = '';
  for (const pair of signedQuery.split('&')) {
    if (pair.startsWith('uifid=')) {
      uifidValue = decode(pair.slice(6));
      break;
    }
  }
  if (!uifidValue) uifidValue = uifid;

  const plain = `${uifidValue}_${ts}_${WEBSIGN_CONST}_${signedQuery}`;
  const signature = md5Hex(plain);
  return `${base}?${signedQuery}&${SIG_KEY}=${signature}`;
}
