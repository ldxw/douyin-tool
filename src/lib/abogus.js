// a_bogus generator — ported from the reference Douyin-Agent Python implementation.
// The server validates layout + checksum, not the random bytes, so Math.random is fine.
import { sm3 } from './sm3.js';

const SALT = 'dhzx';
const EPOCH = 1721836800000;
const RC4_KEY = 211;
const BROWSER_OFFSET = { Chrome: 0, Firefox: 40, Safari: 81, Edge: 125, Huawei: 170 };

const ALPHABET_UA = 'ckdp1h4ZKsUB80/Mfvw36XIgR25+WQAlEi7NLboqYTOPuzmFjJnryx9HVGDaStCe';
const ALPHABET_OUT = 'Dkdpgh2ZmsQB80/MfvV36XI1R45-WUAlEixNLwoqYTOPuzKFjJnry79HbGcaStCe';

const CHECK_FIELDS = [
  24, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 38, 39, 40, 41, 42, 43,
  44, 45, 46, 47, 48, 49, 51, 52, 53, 55, 56, 57, 59, 60, 61, 62, 63, 64,
  65, 66, 67, 68, 69, 70, 71, 72, 73, 74, 79, 80, 84, 85,
];
const OUTPUT_FIELDS = [
  34, 44, 56, 61, 73, 29, 70, 45, 35, 49, 38, 66, 51, 68, 28, 48, 64, 47,
  30, 71, 26, 55, 31, 69, 59, 40, 62, 63, 27, 72, 41, 74, 57, 52, 42, 39,
  33, 67, 53, 43, 65, 46, 36, 24, 60, 32, 79, 80, 84, 85,
];

export const HOSTS = {
  'login.douyin.com': { sdk_version: 1, sdk_minor: 14, l40: 0, l41: 0, l42: 0, aid: 6383, page_id: 6241 },
  'www.douyin.com': { sdk_version: 1, sdk_minor: 8, l40: 132, l41: 1, l42: 1, aid: 6383, page_id: 11881 },
  'live.douyin.com': { sdk_version: 1, sdk_minor: 12, l40: 0, l41: 0, l42: 0, aid: 6383, page_id: 7571 },
  'creator.douyin.com': { sdk_version: 1, sdk_minor: 12, l40: 0, l41: 0, l42: 0, aid: 2906, page_id: 33638 },
};

const TE = new TextEncoder();

/** RFC3986, same as Python urllib.parse.quote(value, safe=''). */
export function encodeStrict(value) {
  return encodeURIComponent(String(value)).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}
/** Python quote(value, safe="!*'()") — used by secsdk canonicalization. */
export function encodeLoose(value) {
  return encodeURIComponent(String(value));
}

function b64(data, alphabet) {
  let out = '';
  for (let i = 0; i < data.length; i += 3) {
    const chunk = [data[i], data[i + 1] ?? 0, data[i + 2] ?? 0];
    const n = Math.min(3, data.length - i);
    const v = (chunk[0] << 16) | (chunk[1] << 8) | chunk[2];
    const idx = [(v >>> 18) & 63, (v >>> 12) & 63, (v >>> 6) & 63, v & 63];
    if (n === 1) out += alphabet[idx[0]] + alphabet[idx[1]] + '==';
    else if (n === 2) out += alphabet[idx[0]] + alphabet[idx[1]] + alphabet[idx[2]] + '=';
    else out += alphabet[idx[0]] + alphabet[idx[1]] + alphabet[idx[2]] + alphabet[idx[3]];
  }
  return out;
}

function rc4(key, data) {
  const box = new Uint8Array(256);
  for (let i = 0; i < 256; i++) box[i] = 255 - i;
  let j = 0;
  for (let i = 0; i < 256; i++) {
    j = (j * box[i] + j + key[i % key.length]) % 256;
    const t = box[i]; box[i] = box[j]; box[j] = t;
  }
  const out = [];
  let i = 0; j = 0;
  for (const b of data) {
    i = (i + 1) % 256;
    j = (j + box[i]) % 256;
    const t = box[i]; box[i] = box[j]; box[j] = t;
    out.push(b ^ box[(box[i] + box[j]) % 256]);
  }
  return out;
}

const le = (value, count) => {
  const out = [];
  for (let i = 0; i < count; i++) out.push(Math.floor(value / 2 ** (8 * i)) & 255);
  return out;
};

const toInt32 = (value) => {
  value &= 0xffffffff;
  return value >= 0x80000000 ? value - 0x100000000 : value;
};

function escapeByte(digest, idx, reserved, fallback, force) {
  let value = idx < digest.length ? digest[idx] : fallback;
  while (value === reserved) {
    idx++;
    value = idx < digest.length ? digest[idx] : fallback;
  }
  return force ? reserved : value;
}

function blend(c0, c1, r0, r1) {
  return [(r0 & 170) | (c0 & 85), (r0 & 85) | (c0 & 170), (r1 & 170) | (c1 & 85), (r1 & 85) | (c1 & 170)];
}

function expand(arr, rng) {
  const out = [];
  let i = 0;
  const n = arr.length;
  while (i < n) {
    if (i + 2 < n) {
      const r = Math.floor(rng() * 1000) & 255;
      out.push(
        (r & 145) | (arr[i] & 110),
        (r & 66) | (arr[i + 1] & 189),
        (r & 44) | (arr[i + 2] & 211),
        (arr[i] & 145) | (arr[i + 1] & 66) | (arr[i + 2] & 44),
      );
    } else {
      out.push(arr[i]);
      if (i + 1 < n && arr[i + 1]) out.push(arr[i + 1]);
    }
    i += 3;
  }
  return out;
}

const counterBucket = (counter) => (counter > 10745 ? 3 : counter > 1283 ? 4 : counter > 139 ? 5 : 6);

function randomCheck(rng, flags) {
  if (flags & 64) {
    const r = Math.floor(rng() * 109);
    return r + 110 + (r % 2);
  }
  const r = Math.floor(rng() * 240);
  return r > 109 ? r + (r % 2) + 1 : r;
}

const permissionBits = (rng) => (Math.floor(rng() * 255) & 77) | 2 | 16 | 32 | 128;
const browserOffset = (rng, browser) => Math.floor(rng() * 40) + (BROWSER_OFFSET[browser] ?? 210);

export class Abogus {
  constructor({ host, ua, geo, platform = 'Win32', hostConfig, rng = Math.random }) {
    this.cfg = { ...(HOSTS[host] || HOSTS['login.douyin.com']), ...(hostConfig || {}) };
    this.ua = ua;
    this.geo = [...geo, platform];
    this.rng = rng;
    this.counter = 2;
  }

  sign(query, body = '') {
    const cfg = this.cfg;
    this.counter += 1;
    const t = Date.now();

    // SM3(SM3(query + "dhzx")), SM3(SM3(body + "dhzx")), SM3(b64(rc4(version, UA)))
    const h1 = sm3(sm3(TE.encode(query + SALT)));
    const h2 = sm3(sm3(TE.encode(body + SALT)));
    const vMain = Number(cfg.sdk_version);
    const vMinor = Number(cfg.sdk_minor);
    const uaCipher = rc4([vMain >> 8, vMain & 255, vMinor & 255], [...this.ua.trim()].map((c) => c.charCodeAt(0)));
    const hUa = sm3(TE.encode(b64(uaCipher, ALPHABET_UA)));

    const flags = 1;
    const L = new Array(88).fill(0);
    L[12] = 3;
    L[23] = [3, 82];
    L[24] = 41;
    L[25] = [1, 0, 1, 0, 1];
    L[26] = Math.trunc((t - EPOCH) / 1000 / 60 / 60 / 24 / 14);
    L[27] = counterBucket(this.counter);
    L[28] = 3;
    le(t, 6).forEach((b, i) => { L[29 + i] = b; });
    L[35] = vMain & 255;
    L[36] = (vMain >> 8) & 255;
    L[37] = [0, 0, 0, 0, flags];
    L[38] = flags & 255;
    L[39] = 0;
    L[40] = Number(cfg.l40);
    L[41] = Number(cfg.l41);
    L[42] = Number(cfg.l42);
    L[43] = 0;
    le(vMinor, 4).forEach((b, i) => { L[44 + i] = b; });
    L[48] = h1[9];
    L[49] = h1[18];
    L[51] = escapeByte(h1, 3, 11, 12, !!(flags & 2));
    L[52] = h2[10];
    L[53] = h2[19];
    L[55] = escapeByte(h2, 4, 8, 9, !!(flags & 4));
    L[56] = hUa[11];
    L[57] = hUa[21];
    L[59] = escapeByte(hUa, 5, 12, 13, !!(flags & 8));
    le(t - 1, 6).forEach((b, i) => { L[60 + i] = b; });
    L[66] = L[12];
    le(Number(cfg.page_id), 4).forEach((b, i) => { L[67 + i] = b; });
    le(Number(cfg.aid), 4).forEach((b, i) => { L[71 + i] = b; });

    const geoStr = this.geo.join('|');
    L[77] = [...geoStr].map((c) => c.charCodeAt(0));
    L[78] = L[77].length;
    L[79] = L[78] & 255;
    L[80] = (L[78] >> 8) & 255;
    const tail = [...`${(t + 3) & 255},`].map((c) => c.charCodeAt(0));
    L[82] = tail;
    L[83] = tail.length;
    L[84] = L[83] & 255;
    L[85] = (L[83] >> 8) & 255;

    const v6 = this.rng() * 65535;
    let a8 = blend(L[25][0], L[25][1], Math.floor(v6) & 255, (Math.floor(v6) >> 8) & 255);
    this.rng();
    a8 = a8.concat(blend(L[25][2], L[25][3], randomCheck(this.rng, flags), permissionBits(this.rng)));
    L[86] = a8;

    let chk = 0;
    for (const b of a8.concat(CHECK_FIELDS.map((s) => L[s]))) chk ^= b;
    L[87] = toInt32(chk);

    const payload = OUTPUT_FIELDS.map((s) => L[s]).concat(L[77], L[82], [L[87]]);
    const head = blend(3, 82, Math.floor(this.rng() * 65535) & 255, browserOffset(this.rng, 'Chrome'));
    const plain = a8.concat(expand(payload, this.rng));
    const cipher = rc4([RC4_KEY], plain.map((x) => x & 0xffff));
    return b64(head.concat(cipher.map((c) => c & 255)), ALPHABET_OUT);
  }

  signPairs(pairs, bodyPairs) {
    const query = pairs.map(([k, v]) => `${k}=${encodeStrict(v)}`).join('&');
    const body = bodyPairs ? bodyPairs.map(([k, v]) => `${k}=${encodeStrict(v)}`).join('&') : '';
    return this.sign(query, body);
  }

  static geoFromDevice(device) {
    const s = device.screen;
    const w = device.window;
    return [s[0], w[3], s[0], w[1], s[0], s[3], s[0], s[1]];
  }

  static fromDevice(host, device, hostConfig) {
    return new Abogus({
      host,
      ua: device.ua,
      geo: Abogus.geoFromDevice(device),
      platform: 'Win32',
      hostConfig,
    });
  }
}
