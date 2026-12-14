// SM3 (GB/T 32905-2016) — used by Douyin's a_bogus signature.
const IV = new Uint32Array([
  0x7380166f, 0x4914b2b9, 0x172442d7, 0xda8a0600,
  0xa96f30bc, 0x163138aa, 0xe38dee4d, 0xb0fb0e4e,
]);

const rotl = (x, n) => {
  n &= 31;
  return ((x << n) | (x >>> (32 - n))) >>> 0;
};
const p0 = (x) => (x ^ rotl(x, 9) ^ rotl(x, 17)) >>> 0;
const p1 = (x) => (x ^ rotl(x, 15) ^ rotl(x, 23)) >>> 0;
const ff = (x, y, z, j) => (j < 16 ? (x ^ y ^ z) : ((x & y) | (x & z) | (y & z))) >>> 0;
const gg = (x, y, z, j) => (j < 16 ? (x ^ y ^ z) : ((x & y) | (~x & z))) >>> 0;
const tj = (j) => (j < 16 ? 0x79cc4519 : 0x7a879d8a);

function compress(v, block, offset) {
  const w = new Uint32Array(68);
  for (let i = 0; i < 16; i++) {
    w[i] = (block[offset + i * 4] << 24) |
      (block[offset + i * 4 + 1] << 16) |
      (block[offset + i * 4 + 2] << 8) |
      block[offset + i * 4 + 3];
  }
  for (let j = 16; j < 68; j++) {
    w[j] = (p1((w[j - 16] ^ w[j - 9] ^ rotl(w[j - 3], 15)) >>> 0) ^
      rotl(w[j - 13], 7) ^ w[j - 6]) >>> 0;
  }
  const w1 = new Uint32Array(64);
  for (let j = 0; j < 64; j++) w1[j] = (w[j] ^ w[j + 4]) >>> 0;

  let a = v[0], b = v[1], c = v[2], d = v[3];
  let e = v[4], f = v[5], g = v[6], h = v[7];
  for (let j = 0; j < 64; j++) {
    const ss1 = rotl((rotl(a, 12) + e + rotl(tj(j), j)) >>> 0, 7);
    const ss2 = (ss1 ^ rotl(a, 12)) >>> 0;
    const tt1 = (ff(a, b, c, j) + d + ss2 + w1[j]) >>> 0;
    const tt2 = (gg(e, f, g, j) + h + ss1 + w[j]) >>> 0;
    d = c;
    c = rotl(b, 9);
    b = a;
    a = tt1;
    h = g;
    g = rotl(f, 19);
    f = e;
    e = p0(tt2);
  }
  v[0] = (v[0] ^ a) >>> 0;
  v[1] = (v[1] ^ b) >>> 0;
  v[2] = (v[2] ^ c) >>> 0;
  v[3] = (v[3] ^ d) >>> 0;
  v[4] = (v[4] ^ e) >>> 0;
  v[5] = (v[5] ^ f) >>> 0;
  v[6] = (v[6] ^ g) >>> 0;
  v[7] = (v[7] ^ h) >>> 0;
}

export function sm3(data) {
  const bytes = data instanceof Uint8Array ? data : new TextEncoder().encode(String(data));
  const len = bytes.length;
  const pad = (56 - ((len + 1) % 64) + 64) % 64;
  const total = len + 1 + pad + 8;
  const buf = new Uint8Array(total);
  buf.set(bytes, 0);
  buf[len] = 0x80;
  const bits = BigInt(len) * 8n;
  for (let i = 0; i < 8; i++) {
    buf[total - 8 + i] = Number((bits >> BigInt(8 * (7 - i))) & 0xffn);
  }
  const v = new Uint32Array(IV);
  for (let off = 0; off < total; off += 64) compress(v, buf, off);
  const out = new Uint8Array(32);
  for (let i = 0; i < 8; i++) {
    const x = v[i];
    out[i * 4] = (x >>> 24) & 255;
    out[i * 4 + 1] = (x >>> 16) & 255;
    out[i * 4 + 2] = (x >>> 8) & 255;
    out[i * 4 + 3] = x & 255;
  }
  return out;
}

export const sm3Hex = (data) => [...sm3(data)].map((b) => b.toString(16).padStart(2, '0')).join('');
