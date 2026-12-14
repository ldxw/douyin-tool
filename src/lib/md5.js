// Minimal MD5 for the x-secsdk-web-signature (Web Crypto has no MD5).
// Implemented literally from RFC 1321's [abcd k s i] operation table.
const S = [
  7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
  5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
  4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
  6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
];
const K = new Uint32Array(64);
for (let i = 0; i < 64; i++) K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000) >>> 0;

const rotl = (x, n) => ((x << n) | (x >>> (32 - n))) >>> 0;

// role order for the four operations in each round: [target, x, y, z]
const ROLES = [
  ['a', 'b', 'c', 'd'],
  ['d', 'a', 'b', 'c'],
  ['c', 'd', 'a', 'b'],
  ['b', 'c', 'd', 'a'],
];

export function md5(data) {
  const bytes = data instanceof Uint8Array ? data : new TextEncoder().encode(String(data));
  const len = bytes.length;
  const pad = (56 - ((len + 1) % 64) + 64) % 64;
  const total = len + 1 + pad + 8;
  const buf = new Uint8Array(total);
  buf.set(bytes, 0);
  buf[len] = 0x80;
  const bits = BigInt(len) * 8n;
  for (let i = 0; i < 8; i++) {
    buf[total - 8 + i] = Number((bits >> BigInt(8 * i)) & 0xffn);
  }

  const state = {
    a: 0x67452301, b: 0xefcdab89, c: 0x98badcfe, d: 0x10325476,
  };
  const M = new Uint32Array(16);
  for (let off = 0; off < total; off += 64) {
    for (let i = 0; i < 16; i++) {
      M[i] = (buf[off + i * 4] |
        (buf[off + i * 4 + 1] << 8) |
        (buf[off + i * 4 + 2] << 16) |
        (buf[off + i * 4 + 3] << 24)) >>> 0;
    }
    const init = { a: state.a, b: state.b, c: state.c, d: state.d };
    for (let i = 0; i < 64; i++) {
      const [t, x, y, z] = ROLES[i % 4];
      const X = state[x], Y = state[y], Z = state[z];
      let f, g;
      if (i < 16) { f = (X & Y) | (~X & Z); g = i; }
      else if (i < 32) { f = (Z & X) | (~Z & Y); g = (5 * i + 1) % 16; }
      else if (i < 48) { f = X ^ Y ^ Z; g = (3 * i + 5) % 16; }
      else { f = Y ^ (X | ~Z); g = (7 * i) % 16; }

      state[t] = (X + rotl((state[t] + (f >>> 0) + K[i] + M[g]) >>> 0, S[i])) >>> 0;
    }
    state.a = (init.a + state.a) >>> 0;
    state.b = (init.b + state.b) >>> 0;
    state.c = (init.c + state.c) >>> 0;
    state.d = (init.d + state.d) >>> 0;
  }
  const out = new Uint8Array(16);
  [state.a, state.b, state.c, state.d].forEach((x, i) => {
    out[i * 4] = x & 255;
    out[i * 4 + 1] = (x >>> 8) & 255;
    out[i * 4 + 2] = (x >>> 16) & 255;
    out[i * 4 + 3] = (x >>> 24) & 255;
  });
  return out;
}

export const md5Hex = (data) => [...md5(data)].map((b) => b.toString(16).padStart(2, '0')).join('');
