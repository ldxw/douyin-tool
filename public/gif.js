/* Pure-JS GIF89a encoder: NeuQuant global palette + GIF LZW. No DOM / wasm needed,
   so it runs in a Web Worker and is unit-testable in Node. */

const NET_SIZE = 256;
const NCYCLES = 100;
const INIT_ALPHA = 1024;
const ALPHA_BIAS_SHIFT = 10;
const ALPHA_DEC = 30;
const INIT_RADIUS = NET_SIZE >> 3;
const RADIUS_BIAS_SHIFT = 6;
const RADIUS_DEC = 30;
const INIT_ALPHA_RADIUS = INIT_ALPHA * INIT_RADIUS;

class NeuQuant {
  constructor(pixels, sampleFac = 10) {
    this.pixels = pixels;
    this.sampleFac = sampleFac;
    this.network = new Float64Array(NET_SIZE * 3);
    this.netPos = new Int32Array(NET_SIZE);
    this.freq = new Float64Array(NET_SIZE);
    this.bias = new Float64Array(NET_SIZE);
    this.radPower = new Int32Array(NET_SIZE >> 3);
    this.bestBias = new Int32Array(NET_SIZE);
    for (let i = 0; i < NET_SIZE; i++) {
      const v = (i << 12) / NET_SIZE;
      this.network[i * 3] = v;
      this.network[i * 3 + 1] = v;
      this.network[i * 3 + 2] = v;
      this.freq[i] = 1 / NET_SIZE;
      this.bias[i] = 0;
    }
    this.learn();
    this.unbiasNet();
    this.buildLookup();
  }

  learn() {
    const pixels = this.pixels;
    const plen = pixels.length;
    if (!plen) return;
    const sampleFac = Math.max(1, this.sampleFac);
    const samplepixels = plen / (3 * sampleFac);
    let delta = (30 + ((sampleFac - 1) / 3)) | 0;
    let alpha = INIT_ALPHA;
    let radius = INIT_RADIUS;
    let rad = Math.max(1, radius >> RADIUS_BIAS_SHIFT);
    this.radPower[0] = 0;
    for (let i = 1; i < rad; i++) this.radPower[i] = alpha * (((rad * rad - i * i) * 256) / (rad * rad)) | 0;
    const step = samplepixels > 1 ? Math.max(3, Math.floor(plen / (samplepixels * 3)) * 3) : 3;
    const limit = samplepixels > 1 ? samplepixels * NCYCLES : NCYCLES;
    const maxIter = Math.min(limit, 120000);
    let pix = 0;
    for (let iter = 0; iter < maxIter; iter++) {
      const o = pix % plen;
      const r = pixels[o];
      const g = pixels[o + 1] ?? r;
      const b = pixels[o + 2] ?? r;
      const i = this.contest(r, g, b);
      this.altersingle(alpha, i, r, g, b);
      if (rad > 1) this.alterneigh(rad, i, r, g, b);
      pix += step;
      if (pix >= plen) pix -= plen;
      if (iter % 100 === 99) {
        alpha -= alpha / ALPHA_DEC;
        radius -= radius / RADIUS_DEC;
        rad = radius >> RADIUS_BIAS_SHIFT;
        if (rad <= 1) rad = 0;
        for (let j = 1; j < rad; j++) this.radPower[j] = alpha * (((rad * rad - j * j) * 256) / (rad * rad)) | 0;
        if (alpha <= 0) break;
      }
    }
  }

  contest(r, g, b) {
    let bestd = 1 << 30;
    let bestbiasd = bestd;
    let bestpos = -1;
    let bestbiaspos = -1;
    const net = this.network;
    for (let i = 0; i < NET_SIZE; i++) {
      const n = i * 3;
      const dist = Math.abs(net[n] - r) + Math.abs(net[n + 1] - g) + Math.abs(net[n + 2] - b);
      if (dist < bestd) { bestd = dist; bestpos = i; }
      const biasdist = dist - (this.bias[i] >> (ALPHA_BIAS_SHIFT - 3));
      if (biasdist < bestbiasd) { bestbiasd = biasdist; bestbiaspos = i; }
      this.freq[i] -= this.freq[i] >> 10;
      this.bias[i] -= this.bias[i] >> ALPHA_BIAS_SHIFT;
    }
    this.freq[bestpos] += INIT_ALPHA;
    this.bias[bestpos] += INIT_ALPHA_RADIUS;
    return bestbiaspos;
  }

  altersingle(alpha, i, r, g, b) {
    const n = i * 3;
    this.network[n] -= (alpha * (this.network[n] - r)) / INIT_ALPHA;
    this.network[n + 1] -= (alpha * (this.network[n + 1] - g)) / INIT_ALPHA;
    this.network[n + 2] -= (alpha * (this.network[n + 2] - b)) / INIT_ALPHA;
  }

  alterneigh(rad, i, r, g, b) {
    let lo = i - rad;
    if (lo < 0) lo = 0;
    let hi = i + rad;
    if (hi > NET_SIZE) hi = NET_SIZE;
    let j = i + 1;
    let k = i - 1;
    let m = 1;
    const net = this.network;
    while (j < hi || k > lo) {
      const a = this.radPower[m++] || 0;
      if (j < hi) {
        const p = j * 3;
        net[p] -= (a * (net[p] - r)) / INIT_ALPHA_RADIUS;
        net[p + 1] -= (a * (net[p + 1] - g)) / INIT_ALPHA_RADIUS;
        net[p + 2] -= (a * (net[p + 2] - b)) / INIT_ALPHA_RADIUS;
        j++;
      }
      if (k > lo) {
        const p = k * 3;
        net[p] -= (a * (net[p] - r)) / INIT_ALPHA_RADIUS;
        net[p + 1] -= (a * (net[p + 1] - g)) / INIT_ALPHA_RADIUS;
        net[p + 2] -= (a * (net[p + 2] - b)) / INIT_ALPHA_RADIUS;
        k--;
      }
    }
  }

  unbiasNet() {
    const palette = new Uint8Array(NET_SIZE * 3);
    this.palette = palette;
    for (let i = 0; i < NET_SIZE; i++) {
      this.network[i * 3] = Math.max(0, Math.min(255, Math.round(this.network[i * 3])));
      this.network[i * 3 + 1] = Math.max(0, Math.min(255, Math.round(this.network[i * 3 + 1])));
      this.network[i * 3 + 2] = Math.max(0, Math.min(255, Math.round(this.network[i * 3 + 2])));
      palette[i * 3] = this.network[i * 3];
      palette[i * 3 + 1] = this.network[i * 3 + 1];
      palette[i * 3 + 2] = this.network[i * 3 + 2];
    }
  }

  buildLookup() {
    // Precompute a 32x32x32 (5 bits/channel) lookup table: 32768 cells, O(1) nearest color.
    const rTab = new Int32Array(32);
    const gTab = new Int32Array(32);
    const bTab = new Int32Array(32);
    const pal = this.palette;
    this.pr = new Int32Array(NET_SIZE);
    this.pg = new Int32Array(NET_SIZE);
    this.pb = new Int32Array(NET_SIZE);
    for (let i = 0; i < NET_SIZE; i++) {
      this.pr[i] = pal[i * 3];
      this.pg[i] = pal[i * 3 + 1];
      this.pb[i] = pal[i * 3 + 2];
    }
    for (let r = 0; r < 32; r++) rTab[r] = r * 8 + 4;
    for (let g = 0; g < 32; g++) gTab[g] = g * 8 + 4;
    for (let b = 0; b < 32; b++) bTab[b] = b * 8 + 4;
    const lut = new Uint8Array(32768);
    for (let r = 0; r < 32; r++) {
      for (let g = 0; g < 32; g++) {
        const base = ((r << 10) | (g << 5));
        for (let b = 0; b < 32; b++) {
          lut[base | b] = this.nearestIndex(rTab[r], gTab[g], bTab[b]);
        }
      }
    }
    this.lut = lut;
  }

  nearestIndex(r, g, b) {
    let best = 0;
    let bestd = 1 << 30;
    for (let i = 0; i < NET_SIZE; i++) {
      const dr = r - this.pr[i];
      const dg = g - this.pg[i];
      const db = b - this.pb[i];
      const d = dr * dr + dg * dg + db * db;
      if (d < bestd) { bestd = d; best = i; }
    }
    return best;
  }

  mapFrame(rgba) {
    const out = new Uint8Array(rgba.length >> 2);
    const lut = this.lut;
    for (let s = 0, p = 0; s < rgba.length; s += 4, p++) {
      out[p] = lut[((rgba[s] >> 3) << 10) | ((rgba[s + 1] >> 3) << 5) | (rgba[s + 2] >> 3)];
    }
    return out;
  }
}

/** Standard GIF LZW compressor. Returns byte stream WITH sub-block framing. */
export function lzwEncode(indexed, minCodeSize = 8) {
  const clearCode = 1 << minCodeSize;
  const eoiCode = clearCode + 1;
  let nextCode = eoiCode + 1;
  let codeSize = minCodeSize + 1;
  let cur = 0;
  let bits = 0;
  const bytes = [];

  const emit = (code) => {
    cur |= code << bits;
    bits += codeSize;
    while (bits >= 8) {
      bytes.push(cur & 0xff);
      cur >>>= 8;
      bits -= 8;
    }
  };

  let table = new Map();
  emit(clearCode);

  if (indexed.length) {
    let prefix = indexed[0];
    for (let i = 1; i < indexed.length; i++) {
      const k = indexed[i];
      const key = (prefix << 8) | k;
      const found = table.get(key);
      if (found !== undefined) {
        prefix = found;
        continue;
      }
      emit(prefix);
      if (nextCode < 4096) {
        table.set(key, nextCode++);
        if (nextCode > (1 << codeSize) && codeSize < 12) codeSize++;
      } else {
        emit(clearCode);
        table = new Map();
        nextCode = eoiCode + 1;
        codeSize = minCodeSize + 1;
      }
      prefix = k;
    }
    emit(prefix);
  }
  emit(eoiCode);
  if (bits > 0) bytes.push(cur & 0xff);

  const framed = [minCodeSize];
  for (let i = 0; i < bytes.length; i += 255) {
    const slice = bytes.slice(i, i + 255);
    framed.push(slice.length, ...slice);
  }
  framed.push(0);
  return Uint8Array.from(framed);
}

/** Encode one or more RGBA frames (Uint8Array/Uint8ClampedArray) into a looping GIF Blob/bytes. */
export function encodeGif(frames, width, height, delaysCs, { sampleFac = 8, onProgress = null } = {}) {
  if (!frames?.length || !width || !height) throw new Error('GIF 帧为空');
  const pxCount = width * height;
  const sample = new Uint8Array(pxCount * 3);
  const src = frames[0];
  for (let p = 0; p < pxCount; p++) {
    sample[p * 3] = src[p * 4];
    sample[p * 3 + 1] = src[p * 4 + 1];
    sample[p * 3 + 2] = src[p * 4 + 2];
  }
  const nq = new NeuQuant(sample, sampleFac);

  const out = [];
  const pushStr = (s) => { for (let i = 0; i < s.length; i++) out.push(s.charCodeAt(i)); };
  const push16 = (v) => { out.push(v & 0xff, (v >> 8) & 0xff); };

  pushStr('GIF89a');
  push16(width);
  push16(height);
  out.push(0xf7, 0, 0); // global 256-color palette, no GCE transparency
  for (let i = 0; i < nq.palette.length; i++) out.push(nq.palette[i]);
  out.push(0x21, 0xff, 11, ...[...'NETSCAPE2.0'].map((c) => c.charCodeAt(0)), 3, 1, 0, 0, 0);

  for (let f = 0; f < frames.length; f++) {
    const delay = Math.max(2, Math.round(delaysCs?.[f] ?? 10));
    out.push(0x21, 0xf9, 4, 0x04, delay & 0xff, (delay >> 8) & 0xff, 0, 0);
    out.push(0x2c);
    push16(0);
    push16(0);
    push16(width);
    push16(height);
    out.push(0); // full frame, no local palette, no interlace
    const lzw = lzwEncode(nq.mapFrame(frames[f]), 8);
    for (let i = 0; i < lzw.length; i++) out.push(lzw[i]);
    onProgress?.((f + 1) / frames.length);
  }
  out.push(0x3b);
  return new Uint8Array(out);
}
